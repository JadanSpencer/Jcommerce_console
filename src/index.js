import React from 'react';
import ReactDOM from 'react-dom/client';
import './App.css';
import './theme-lacquer.css';
import './theme-polish.css';
import './theme-pro.css';
import './theme-studio.css';
import './theme-refresh.css';
// J-Commerce brand fonts, bundled so they work offline
import '@fontsource-variable/fraunces';
import '@fontsource/hanken-grotesk/400.css';
import '@fontsource/hanken-grotesk/500.css';
import '@fontsource/hanken-grotesk/600.css';
import '@fontsource/hanken-grotesk/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './theme-jc.css';
import App from './App';
import { startTypedBackup } from './typedBackup';

startTypedBackup();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
