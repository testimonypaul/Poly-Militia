import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConnectButton, ase1ToHex, useContract, useWallet } from '@asentum/connect';
import { WalletChooser, shortAddress, useAseVault } from './aseVault.jsx';

const NAME_REGISTRY_CONTRACT = 'ase1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqty736ey';
const GAME_URL = '/game/index.html';
const API_URL = '/api/poly-militia-leaderboard';
const DIFFICULTIES = ['Easy', 'Medium', 'Hard'];
const hiddenConnectStyle = {
  position: 'absolute', width: 1, height: 1, padding: 0,
  overflow: 'hidden', pointerEvents: 'none', color: 'transparent', fontSize: 0,
};

function validPrimaryName(value) {
  const name = String(value || '').trim().replace(/^@/, '').toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/.test(name) && !name.includes('--') ? `@${name}` : '';
}

export default function App() {
  const asentumWallet = useWallet();
  const vault = useAseVault();
  const registry = useContract(NAME_REGISTRY_CONTRACT);
  const registryRef = useRef(registry);
  registryRef.current = registry;
  const vaultActive = Boolean(vault.address);
  const connected = vaultActive || asentumWallet.connected;
  const address = vaultActive ? vault.address : (asentumWallet.address || '');
  const canRank = /^ase1[0-9a-z]{20,100}$/i.test(String(address || ''));
  const [chooserOpen, setChooserOpen] = useState(false);
  const [difficulty, setDifficulty] = useState(0);
  const [scores, setScores] = useState([]);
  const [resolvedNames, setResolvedNames] = useState({});
  const [primaryName, setPrimaryName] = useState('');
  const [loadingScores, setLoadingScores] = useState(true);
  const [scoreError, setScoreError] = useState('');
  const [scoreStatus, setScoreStatus] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const frameRef = useRef(null);
  const nameCache = useRef(new Map());

  const resolveName = useCallback(async (wallet) => {
    const normalizedWallet = String(wallet || '').trim().toLowerCase();
    if (!normalizedWallet) return '';
    if (nameCache.current.has(normalizedWallet)) return nameCache.current.get(normalizedWallet);
    try {
      const registryAddress = normalizedWallet.startsWith('ase1') ? ase1ToHex(normalizedWallet) : normalizedWallet;
      const value = await registryRef.current.view('primaryOf', [registryAddress]);
      const name = validPrimaryName(value);
      nameCache.current.set(normalizedWallet, name);
      return name;
    } catch {
      nameCache.current.set(normalizedWallet, '');
      return '';
    }
  }, []);

  const fetchScores = useCallback(async () => {
    setLoadingScores(true);
    setScoreError('');
    try {
      const response = await fetch(`${API_URL}?difficulty=${difficulty}`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load global scores.');
      setScores(Array.isArray(data.scores) ? data.scores : []);
      setLastUpdated(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (error) {
      setScoreError(error?.message || 'Could not load the global leaderboard.');
      setScores([]);
    } finally {
      setLoadingScores(false);
    }
  }, [difficulty]);

  useEffect(() => {
    fetchScores();
  }, [fetchScores, refreshKey]);

  useEffect(() => {
    if (!address) {
      setPrimaryName('');
      return undefined;
    }
    let active = true;
    resolveName(address).then((name) => { if (active) setPrimaryName(name); });
    return () => { active = false; };
  }, [address, resolveName]);

  useEffect(() => {
    let active = true;
    const wallets = [...new Set(scores.map((score) => String(score.wallet || '').trim().toLowerCase()).filter(Boolean))];
    Promise.all(wallets.map(async (wallet) => [wallet, await resolveName(wallet)]))
      .then((entries) => {
        if (!active) return;
        setResolvedNames((current) => ({ ...current, ...Object.fromEntries(entries.filter(([, name]) => name)) }));
      });
    return () => { active = false; };
  }, [scores, resolveName]);

  useEffect(() => {
    let active = true;
    const receiveResult = async (event) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if (event.data?.type !== 'ASEPLAY_POLY_MILITIA_RESULT') return;
      const result = event.data.payload || {};
      if (!Number.isInteger(result.difficulty) || result.difficulty < 0 || result.difficulty > 2) return;
      setDifficulty(result.difficulty);

      if (result.bots !== 7) {
        setScoreStatus('Not ranked: global leaderboard entries require all 7 bots.');
        return;
      }
      if (!canRank) {
        setScoreStatus('Match complete. Connect an Asentum wallet before your next 7-bot match to submit your human score.');
        return;
      }

      setScoreStatus('Submitting your human score to the global leaderboard…');
      try {
        const response = await fetch(API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            wallet: address,
            bots: result.bots,
            difficulty: result.difficulty,
            kills: result.kills,
            deaths: result.deaths,
            duration: result.duration,
            killLimit: result.killLimit,
            map: result.map,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Score submission failed.');
        if (!active) return;
        setScoreStatus(data.saved
          ? (data.improved ? 'New personal best saved to the global leaderboard!' : 'Ranked match recorded. Your personal best remains on the board.')
          : (data.message || 'This match did not produce a ranked score.'));
        if (data.saved) setRefreshKey((value) => value + 1);
      } catch (error) {
        if (active) setScoreStatus(error?.message || 'Could not submit the score.');
      }
    };
    window.addEventListener('message', receiveResult);
    return () => { active = false; window.removeEventListener('message', receiveResult); };
  }, [address, canRank]);

  const connectWallet = () => setChooserOpen(true);
  const connectAsentum = () => {
    setChooserOpen(false);
    asentumWallet.openConnect();
  };
  const connectAseVault = () => {
    setChooserOpen(false);
    void vault.connect();
  };
  const enterFullscreen = async () => {
    setFullscreenError('');
    try {
      if (!frameRef.current?.requestFullscreen) throw new Error('Fullscreen is not supported by this browser.');
      await frameRef.current.requestFullscreen();
    } catch (error) {
      setFullscreenError(error?.message || 'Could not enter fullscreen. Check your browser permissions.');
    }
  };

  const displayedWallet = useMemo(() => primaryName || shortAddress(address), [primaryName, address]);

  return (
    <div className="site-shell">
      <div className="top-line" aria-hidden="true" />
      <header className="site-header">
        <a className="brand" href="/" aria-label="Poly Militia home">
          <span className="brand-mark">PM</span>
          <span className="brand-name">POLY <b>MILITIA</b><small>JETPACK DEATHMATCH</small></span>
        </a>
        <div className="header-right">
          <span className="network-pill"><i /> ASENTUM TESTNET</span>
          {!connected ? (
            <button className="wallet-button" type="button" onClick={connectWallet} disabled={vault.connecting}>
              {vault.connecting ? 'CONNECTING…' : 'CONNECT WALLET'}
            </button>
          ) : vaultActive ? (
            <button className="wallet-button wallet-connected" type="button" onClick={() => void vault.disconnect()}>
              {displayedWallet} · DISCONNECT
            </button>
          ) : null}
          <ConnectButton
            className="wallet-button wallet-connected"
            style={connected && !vaultActive ? undefined : hiddenConnectStyle}
            bg="transparent"
            border="none"
            radius={10}
            text={connected && !vaultActive ? displayedWallet : '\u200b'}
          />
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><span /> ORIGINAL ARENA · SEASON 01</div>
            <h1>ENTER THE<br /><em>BATTLEFIELD.</em></h1>
            <p>Strap in, fire up your jetpack and take on the bots. Pick a map, choose your difficulty, and fight your way onto the global leaderboard.</p>
            <div className="hero-chips"><span>3 MAPS + MORE</span><span>UP TO 7 BOTS</span><span>3 DIFFICULTIES</span></div>
          </div>
          <div className="hero-art">
            <img src="/poly-militia-cover.jpeg" alt="Poly Militia game cover artwork" />
            <div className="hero-art-shade" />
            <span className="hero-art-stamp">DEPLOY<br />NOW</span>
          </div>
        </section>

        <section className="arena-section" aria-labelledby="arena-title">
          <div className="section-heading">
            <div><span className="section-kicker">LIVE ARENA</span><h2 id="arena-title">THE GAME</h2><p>Choose your settings inside the game, then deploy.</p></div>
            <button className="fullscreen-button" type="button" onClick={enterFullscreen}>⛶ PLAY FULLSCREEN</button>
          </div>
          {fullscreenError && <p className="inline-error" role="status">{fullscreenError}</p>}
          <div className="game-frame-wrap">
            {!frameLoaded && <div className="game-loading"><span className="loading-mark">PM</span><strong>INITIALIZING POLY MILITIA</strong><small>Loading the original game build…</small></div>}
            <iframe
              ref={frameRef}
              className="game-frame"
              src={GAME_URL}
              title="Poly Militia — Low-Poly Jetpack Deathmatch"
              allow="fullscreen; pointer-lock; autoplay; gamepad"
              allowFullScreen
              loading="eager"
              onLoad={() => setFrameLoaded(true)}
            />
          </div>
          <div className="game-foot"><span>KEYBOARD · MOUSE · TOUCH</span><span>7 BOTS REQUIRED FOR GLOBAL RANKING</span><span>ESC TO EXIT FULLSCREEN</span></div>
        </section>

        <section className="leaderboard-section" aria-labelledby="leaderboard-title">
          <div className="leaderboard-heading">
            <div><span className="section-kicker">GLOBAL COMPETITION</span><h2 id="leaderboard-title">HIGH <em>SCORES</em></h2><p>One global board per difficulty · Human kills only · Best score per wallet</p></div>
            <div className="leaderboard-live"><i /> GLOBAL RANKING</div>
          </div>
          <div className="leaderboard-tools">
            <div className="difficulty-tabs" role="tablist" aria-label="Leaderboard difficulty">
              {DIFFICULTIES.map((label, index) => (
                <button key={label} type="button" role="tab" aria-selected={difficulty === index} className={difficulty === index ? 'active' : ''} onClick={() => setDifficulty(index)}>{label}</button>
              ))}
            </div>
            <div className="leaderboard-account">
              {connected ? <span className="account-connected"><i /> {displayedWallet}</span> : <button type="button" onClick={connectWallet}>CONNECT TO RANK ↗</button>}
            </div>
          </div>
          {scoreStatus && <p className="score-status" role="status">{scoreStatus}</p>}
          <div className="scores-table-wrap">
            <table className="scores-table">
              <thead><tr><th>RANK</th><th>PLAYER</th><th>KILLS</th><th>DEATHS</th><th>MATCHES</th></tr></thead>
              <tbody>
                {loadingScores ? (
                  <tr><td colSpan="5" className="empty-state">Loading global scores…</td></tr>
                ) : scoreError ? (
                  <tr><td colSpan="5" className="empty-state error-state">{scoreError}</td></tr>
                ) : scores.length === 0 ? (
                  <tr><td colSpan="5" className="empty-state">No ranked scores yet. Be the first to qualify.</td></tr>
                ) : scores.map((score) => (
                  <tr key={score.rank}>
                    <td><span className="rank-number">#{String(score.rank).padStart(2, '0')}</span></td>
                    <td className="score-player">{resolvedNames[String(score.wallet || '').toLowerCase()] || score.player}</td>
                    <td className="score-kills">{score.kills}</td>
                    <td>{score.deaths}</td>
                    <td>{score.matches}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="leaderboard-foot"><span>Only the human player's results count. Bot scores never enter the board.</span><span>{lastUpdated ? `UPDATED ${lastUpdated}` : 'AUTO-REFRESH ENABLED'}</span><button type="button" onClick={() => setRefreshKey((value) => value + 1)}>↻ REFRESH</button></div>
        </section>

        <section className="rules-strip">
          <div><b>01</b><span><strong>Choose your fight</strong><small>Pick your map, difficulty and kill limit.</small></span></div>
          <div><b>02</b><span><strong>Play with seven bots</strong><small>All 7 bots are required for a ranked match.</small></span></div>
          <div><b>03</b><span><strong>Climb the board</strong><small>Connect an Asentum wallet to submit your best.</small></span></div>
        </section>
      </main>

      <footer className="site-footer">
        <span><b>POLY MILITIA</b> · LOW-POLY JETPACK DEATHMATCH</span>
        <span>POWERED BY ASENTUM <i /> <a href="https://ase-play.fun" target="_blank" rel="noreferrer">ASE-PLAY ECOSYSTEM ↗</a></span>
      </footer>

      <WalletChooser
        open={chooserOpen && !connected}
        busy={vault.connecting}
        onClose={() => setChooserOpen(false)}
        onAsentum={connectAsentum}
        onAseVault={connectAseVault}
      />
    </div>
  );
}
