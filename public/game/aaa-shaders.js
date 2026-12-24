/* POLY MILITIA — WebGL2 screen-space AAA shader suite.
 * The source game is 2D Canvas. These passes infer a shallow material/depth
 * field from the rendered frame; they do not pretend the scene is 3D geometry.
 */
(function () {
  'use strict';

  const fullscreenVertex = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

  // Per-pixel material pass: infer a soft normal field and material response
  // from luminance gradients, chroma and local contrast in the existing scene.
  const materialFragment = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform vec2 uTexel;
out vec4 outMaterial;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec3 center = texture(uScene, vUv).rgb;
  vec2 px = uTexel * 1.35;

  float leftL = luma(texture(uScene, vUv - vec2(px.x, 0.0)).rgb);
  float rightL = luma(texture(uScene, vUv + vec2(px.x, 0.0)).rgb);
  float downL = luma(texture(uScene, vUv - vec2(0.0, px.y)).rgb);
  float upL = luma(texture(uScene, vUv + vec2(0.0, px.y)).rgb);

  vec2 gradient = vec2(rightL - leftL, upL - downL);
  float edgeEnergy = length(gradient);
  vec3 normal = normalize(vec3(-gradient * 3.1, 1.0));

  float hi = max(max(center.r, center.g), center.b);
  float lo = min(min(center.r, center.g), center.b);
  float saturation = (hi - lo) / max(hi, 0.025);
  float value = luma(center);

  // Matte low-chroma surfaces stay rough; saturated/highlighted details get
  // a tighter specular response. This material field is regenerated per frame.
  float polished = smoothstep(0.06, 0.58, saturation) *
                   smoothstep(0.24, 0.92, value);
  float roughness = clamp(mix(0.94, 0.31, polished), 0.24, 0.98);
  float metallic = clamp((saturation - 0.24) * 0.34 *
                         smoothstep(0.25, 0.88, value), 0.0, 0.28);

  outMaterial = vec4(normal.xy * 0.5 + 0.5, roughness, metallic);
}
`;

  const postFragment = `#version 300 es
precision highp float;
in vec2 vUv;

uniform sampler2D uScene;
uniform sampler2D uMaterial;
uniform sampler2D uHistory;
uniform sampler2D uPreviousScene;
uniform sampler2D uEnvironment;
uniform vec2 uTexel;
uniform float uTime;
uniform float uDelta;
uniform float uExposure;
uniform float uHistoryValid;

out vec4 outColor;

const float PI = 3.14159265359;

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 toLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 toSRGB(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}

vec3 acesToneMap(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) /
               (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 fresnelSchlick(float cosTheta, vec3 f0) {
  float f = pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  return f0 + (1.0 - f0) * f;
}

vec2 environmentUV(vec3 direction) {
  direction = normalize(direction);
  float longitude = atan(direction.z, direction.x) / (2.0 * PI) + 0.5;
  float latitude = acos(clamp(direction.y, -1.0, 1.0)) / PI;
  return vec2(fract(longitude), clamp(latitude, 0.001, 0.999));
}

vec3 sampleEnvironment(vec3 direction, float roughness) {
  vec2 uv = environmentUV(direction);
  float mip = clamp(roughness, 0.0, 1.0) * 5.0;
  // The generated equirectangular environment is stored with a 4x radiance
  // scale so highlights remain above display white during lighting.
  return textureLod(uEnvironment, uv, mip).rgb * 4.0;
}

vec3 bloomAt(vec2 uv) {
  vec2 a = uTexel * 2.2;
  vec2 b = uTexel * 4.5;
  vec3 sum = vec3(0.0);
  sum += max(toLinear(texture(uScene, uv + vec2( a.x, 0.0)).rgb) - 0.80, 0.0);
  sum += max(toLinear(texture(uScene, uv + vec2(-a.x, 0.0)).rgb) - 0.80, 0.0);
  sum += max(toLinear(texture(uScene, uv + vec2(0.0,  a.y)).rgb) - 0.80, 0.0);
  sum += max(toLinear(texture(uScene, uv + vec2(0.0, -a.y)).rgb) - 0.80, 0.0);
  sum += max(toLinear(texture(uScene, uv + vec2( b.x,  b.y)).rgb) - 0.80, 0.0) * 0.65;
  sum += max(toLinear(texture(uScene, uv + vec2(-b.x,  b.y)).rgb) - 0.80, 0.0) * 0.65;
  sum += max(toLinear(texture(uScene, uv + vec2( b.x, -b.y)).rgb) - 0.80, 0.0) * 0.65;
  sum += max(toLinear(texture(uScene, uv + vec2(-b.x, -b.y)).rgb) - 0.80, 0.0) * 0.65;
  return sum * 0.055;
}

vec2 estimateVelocity(vec3 currentColor, out float residualDifference) {
  if (uHistoryValid < 0.5) {
    residualDifference = 1.0;
    return vec2(0.0);
  }

  float centerDifference = distance(
    currentColor, texture(uPreviousScene, vUv).rgb
  );
  float bestDifference = centerDifference;
  vec2 bestOffset = vec2(0.0);
  vec2 searchStep = uTexel * 2.2;

  // Small 3x3 block match estimates screen-space velocity without altering
  // game physics or requiring per-object motion-vector instrumentation.
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      if (x == 0 && y == 0) continue;
      vec2 offset = vec2(float(x), float(y)) * searchStep;
      float difference = distance(
        currentColor,
        texture(uPreviousScene, clamp(vUv + offset, vec2(0.001), vec2(0.999))).rgb
      );
      if (difference + 0.018 < bestDifference) {
        bestDifference = difference;
        bestOffset = offset;
      }
    }
  }

  // Preserve the match residual so a camera/map cut cannot blend a stale
  // frame back into a completely different scene.
  residualDifference = bestDifference;

  // Reject ambiguous flow in flat sky/UI regions.
  return bestDifference < centerDifference - 0.025 ? -bestOffset : vec2(0.0);
}

float hashNoise(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7)) + uTime * 0.17) * 43758.5453);
}

void main() {
  vec4 source = texture(uScene, vUv);
  vec4 material = texture(uMaterial, vUv);
  vec3 base = toLinear(source.rgb);

  vec2 encodedNormal = material.rg * 2.0 - 1.0;
  vec3 normal = normalize(vec3(
    encodedNormal,
    sqrt(max(0.08, 1.0 - dot(encodedNormal, encodedNormal)))
  ));
  float roughness = clamp(material.b, 0.24, 0.98);
  float metallic = clamp(material.a, 0.0, 0.28);

  // Screen-space ambient/contact occlusion from local silhouette contrast.
  float leftL = luma(texture(uScene, vUv - vec2(uTexel.x * 1.5, 0.0)).rgb);
  float rightL = luma(texture(uScene, vUv + vec2(uTexel.x * 1.5, 0.0)).rgb);
  float downL = luma(texture(uScene, vUv - vec2(0.0, uTexel.y * 1.5)).rgb);
  float upL = luma(texture(uScene, vUv + vec2(0.0, uTexel.y * 1.5)).rgb);
  float edgeEnergy = length(vec2(rightL - leftL, upL - downL));
  float contactOcclusion = 1.0 - smoothstep(0.025, 0.17, edgeEnergy) * 0.075;

  // A restrained GGX-style direct response and split-sum-like environment
  // response. Normals/materials are image-derived because the game is 2D.
  vec3 viewDirection = vec3(0.0, 0.0, 1.0);
  vec3 lightDirection = normalize(vec3(-0.36, 0.54, 0.76));
  vec3 halfVector = normalize(viewDirection + lightDirection);
  float nDotV = max(dot(normal, viewDirection), 0.04);
  float nDotL = max(dot(normal, lightDirection), 0.0);
  float nDotH = max(dot(normal, halfVector), 0.0);
  float vDotH = max(dot(viewDirection, halfVector), 0.0);

  float alpha = roughness * roughness;
  float alpha2 = alpha * alpha;
  float denominator = max(PI * pow(nDotH * nDotH * (alpha2 - 1.0) + 1.0, 2.0), 0.001);
  float distribution = alpha2 / denominator;
  float k = pow(roughness + 1.0, 2.0) / 8.0;
  float geometryV = nDotV / (nDotV * (1.0 - k) + k);
  float geometryL = nDotL / (nDotL * (1.0 - k) + k);
  vec3 f0 = mix(vec3(0.04), base, metallic);
  vec3 fresnel = fresnelSchlick(vDotH, f0);
  vec3 specularBRDF = distribution * geometryV * geometryL * fresnel /
                      max(4.0 * nDotV * max(nDotL, 0.04), 0.001);

  vec3 reflected = reflect(-viewDirection, normal);
  vec3 environmentSpecular = sampleEnvironment(reflected, roughness) *
                             fresnel * (0.075 + metallic * 0.20);
  vec3 environmentDiffuse = sampleEnvironment(normal, 1.0) *
                            base * (1.0 - metallic) * 0.035;
  vec3 directLight = (base * (1.0 - metallic) / PI + specularBRDF) *
                     vec3(1.0, 0.94, 0.86) * nDotL * 0.26;

  // Screen-space reflection approximation, blended with the procedural
  // HDR environment and heavily gated to glossy image-derived materials.
  vec2 reflectionUV = clamp(
    vUv + reflected.xy * (0.006 + (1.0 - roughness) * 0.025),
    vec2(0.002), vec2(0.998)
  );
  vec3 screenReflection = toLinear(texture(uScene, reflectionUV).rgb);
  float reflectionWeight = (1.0 - roughness) * metallic * 0.12;
  vec3 reflections = mix(environmentSpecular, screenReflection * fresnel,
                         0.22) * (1.0 + reflectionWeight);

  // Velocity-based blur and temporal reprojection share the same optical-flow
  // estimate. Static pixels resolve to zero velocity to avoid sky ghosting.
  float flowResidual = 0.0;
  vec2 velocity = estimateVelocity(source.rgb, flowResidual);
  float motionPixels = length(velocity / max(uTexel, vec2(0.000001)));
  float blurAmount = clamp(motionPixels * 0.075, 0.0, 0.38) *
                     clamp(uDelta * 60.0, 0.35, 1.5);
  vec3 motionColor = base * 0.34;
  motionColor += toLinear(texture(uScene, clamp(vUv + velocity * 0.25, vec2(0.001), vec2(0.999))).rgb) * 0.22;
  motionColor += toLinear(texture(uScene, clamp(vUv + velocity * 0.50, vec2(0.001), vec2(0.999))).rgb) * 0.22;
  motionColor += toLinear(texture(uScene, clamp(vUv + velocity * 0.75, vec2(0.001), vec2(0.999))).rgb) * 0.22;
  vec3 motionBase = mix(base, motionColor, blurAmount);

  vec3 color = motionBase * contactOcclusion;
  color += environmentDiffuse + directLight + reflections * 0.22;
  color += bloomAt(vUv) * 0.32;

  // Apply atmospheric depth only to low-detail/background regions so the
  // HUD and foreground combat silhouettes keep their readability.
  float backgroundMask = 1.0 - smoothstep(0.012, 0.075, edgeEnergy);
  float atmosphericDepth = smoothstep(0.28, 0.96, 1.0 - vUv.y);
  float haze = backgroundMask * atmosphericDepth * 0.12;
  color = mix(color, vec3(0.105, 0.19, 0.26), haze);

  // Cinematic exposure, ACES filmic shoulder and subtle lens vignette.
  color = acesToneMap(color * uExposure);
  float vignette = 1.0 - smoothstep(0.18, 0.95, length((vUv - 0.5) * vec2(0.9, 1.05)));
  color *= mix(0.92, 1.0, vignette);
  color = toSRGB(color);

  // Temporal anti-aliasing with neighborhood-safe history clamping.
  if (uHistoryValid > 0.5) {
    vec2 historyUV = clamp(vUv - velocity, vec2(0.001), vec2(0.999));
    vec3 history = texture(uHistory, historyUV).rgb;
    vec3 historyClamped = clamp(history, color - 0.12, color + 0.12);
    float stability = 1.0 - smoothstep(0.0, 0.025, length(velocity / max(uTexel, vec2(0.000001))));
    float historyWeight = 0.78 * stability *
                          (1.0 - smoothstep(0.08, 0.22, flowResidual));
    color = mix(color, historyClamped, historyWeight);
  }

  float grain = (hashNoise(gl_FragCoord.xy) - 0.5) * 0.006;
  color = clamp(color + grain, 0.0, 1.0);
  outColor = vec4(color, 1.0);
}
`;

  const presentFragment = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uFrame;
out vec4 outColor;
void main() {
  outColor = texture(uFrame, vUv);
}
`;

  window.AAAShaders = Object.freeze({
    fullscreenVertex,
    materialFragment,
    postFragment,
    presentFragment
  });
})();
