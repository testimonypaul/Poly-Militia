import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AseVaultProvider } from '@asevault/connect';

// AseVault (mobile wallet) support for ASE-PLAY.
// Reads still go through @asentum/connect's public RPC. Only the wallet connection
// and signed contract calls are routed through AseVault when it is the active wallet.

const AseVaultContext = createContext(null);

function errorInfo(error) {
  return `${String(error?.code || '')} ${String(error?.message || error || '')}`;
}
function isRejection(error) { return /reject|denied|declin|cancel|dismiss/i.test(errorInfo(error)); }
function isSessionProblem(error) { return /session/i.test(String(error?.code || '')) || /session (expired|not found)|no session/i.test(String(error?.message || '')); }

function friendlyConnectError(error) {
  const info = errorInfo(error);
  if (isRejection(error)) return 'Connection cancelled in AseVault.';
  if (/NOT_INSTALLED/i.test(info)) return 'AseVault was not found. Open this site inside the AseVault app, or use the QR code.';
  if (/RELAY/i.test(info)) return 'Could not reach the AseVault relay. Check your connection and try again.';
  return String(error?.message || error || '') || 'Could not connect to AseVault.';
}

export function AseVaultWalletProvider({ dappName = 'ASE-PLAY', children }) {
  const walletRef = useRef(null);
  const [address, setAddress] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');

  const getWallet = useCallback(() => {
    if (!walletRef.current) {
      // Ask for contract_interaction explicitly: the SDK's default permission set does not list it,
      // and the casino needs it for stake, settle and refund calls.
      walletRef.current = new AseVaultProvider({
        name: dappName,
        permissions: ['view_address', 'request_transaction', 'request_signature', 'contract_interaction'],
      });
    }
    return walletRef.current;
  }, [dappName]);

  // The SDK restores a saved session, and finishes a phone deep-link return, when it is
  // constructed. So build it as soon as the app loads, not when the user clicks connect.
  useEffect(() => {
    const wallet = getWallet();
    if (wallet.connected && wallet.address) setAddress(String(wallet.address));
    const offs = [];
    try {
      offs.push(wallet.on('accountsChanged', (accounts) => {
        const next = Array.isArray(accounts) ? accounts[0] : accounts;
        setAddress(next ? String(next) : (wallet.address ? String(wallet.address) : null));
      }));
    } catch (e) { /* event not supported */ }
    try { offs.push(wallet.on('disconnect', () => setAddress(null))); } catch (e) { /* ignore */ }
    return () => { offs.forEach((off) => { try { if (typeof off === 'function') off(); } catch (e) { /* ignore */ } }); };
  }, [getWallet]);

  const connect = useCallback(async () => {
    setError('');
    setConnecting(true);
    try {
      const wallet = getWallet();
      const result = await wallet.connect();
      const next = result?.address || wallet.address || wallet.selectedAddress;
      if (!next) throw new Error('AseVault did not return an address.');
      setAddress(String(next));
      return String(next);
    } catch (e) {
      setError(friendlyConnectError(e));
      return null;
    } finally {
      setConnecting(false);
    }
  }, [getWallet]);

  const disconnect = useCallback(async () => {
    try { if (walletRef.current) await walletRef.current.disconnect(); } catch (e) { /* ignore */ }
    setAddress(null);
    setError('');
  }, []);

  // Same shape as @asentum/connect's contract.call(method, args, value) -> txHash.
  const call = useCallback(async (to, method, args, value) => {
    const wallet = walletRef.current;
    if (!wallet || !address) throw new Error('AseVault is not connected.');
    const request = { to, method, args: Array.isArray(args) ? args : [] };
    if (value !== undefined && value !== null && String(value) !== '0') request.value = String(value);
    try {
      const result = await wallet.callContract(request);
      return result?.txHash;
    } catch (e) {
      // Keep the word "rejected" so the app's existing cancel handling recognises it.
      if (isRejection(e)) throw new Error('Request rejected in AseVault.');
      if (isSessionProblem(e)) {
        setAddress(null);
        throw new Error('Your AseVault session expired. Please reconnect your wallet.');
      }
      throw e;
    }
  }, [address]);

  const value = useMemo(() => ({ address, connecting, error, connect, disconnect, call }), [address, connecting, error, connect, disconnect, call]);
  return <AseVaultContext.Provider value={value}>{children}</AseVaultContext.Provider>;
}

export function useAseVault() {
  return useContext(AseVaultContext) || { address: null, connecting: false, error: '', connect: async () => null, disconnect: async () => {}, call: async () => { throw new Error('AseVault is not available.'); } };
}

export function shortAddress(address) {
  const text = String(address || '');
  return text.length > 14 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text;
}

function phoneBrowserWithoutVault() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const inVault = Boolean(window.__asevaultBridge || window.asevault);
  return mobile && !inVault;
}

export function WalletChooser({ open, onClose, onAsentum, onAseVault, busy }) {
  if (!open) return null;
  const optionClass = 'w-full text-left rounded-xl border border-slate-700 bg-[#0a0d1f] px-4 py-3 hover:border-cyan-400 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Connect a wallet" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0e1024] p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-white">Connect a wallet</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-slate-400 hover:text-white cursor-pointer">✕</button>
        </div>
        <div className="space-y-2">
          <button type="button" onClick={onAsentum} className={optionClass}>
            <span className="block text-sm font-bold text-white">Asentum Wallet</span>
            <span className="block text-[11px] text-slate-400">Browser extension or Telegram</span>
          </button>
          <button type="button" onClick={onAseVault} disabled={busy} className={optionClass}>
            <span className="block text-sm font-bold text-white">AseVault</span>
            <span className="block text-[11px] text-slate-400">Mobile wallet — scan the QR code or open the app</span>
          </button>
        </div>
        {phoneBrowserWithoutVault() && (
          <p className="mt-3 text-[10px] text-amber-300">On a phone, for the smoothest play open this site from the dApps tab inside the AseVault app.</p>
        )}
        <p className="mt-3 text-[10px] text-slate-500">Your keys stay in your wallet. Every transaction needs your approval.</p>
      </div>
    </div>
  );
}
