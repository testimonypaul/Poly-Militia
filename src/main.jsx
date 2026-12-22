import React from 'react';
import ReactDOM from 'react-dom/client';
import { AsentumProvider } from '@asentum/connect';
import { AseVaultWalletProvider } from './aseVault.jsx';
import App from './App.jsx';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AsentumProvider
      rpc="https://testnet.asentum.com"
      allowCustomRpc={false}
      dappName="Poly Militia"
      telegramBot="AsentumBot"
      persist={true}
      onConnect={(address) => console.log('Poly Militia wallet connected:', address)}
      onDisconnect={() => console.log('Poly Militia wallet disconnected')}
    >
      <AseVaultWalletProvider dappName="Poly Militia">
        <App />
      </AseVaultWalletProvider>
    </AsentumProvider>
  </React.StrictMode>,
);
