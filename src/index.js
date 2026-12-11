import React from 'react';
import ReactDOM from 'react-dom/client';
import './App.css';
import './theme-lacquer.css';
import './theme-polish.css';
import './theme-pro.css';
import './theme-studio.css';
import './theme-midnight.css';
import App from './App';
import { startTypedBackup } from './typedBackup';
import { startArt3d } from './art3d';

startTypedBackup();
startArt3d();

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
