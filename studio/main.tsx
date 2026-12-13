import { createRoot } from 'react-dom/client';
import '@fontsource/press-start-2p';
import './styles.css';
import { App } from './ui/App';
import { store } from './core/store';
import { startViewport } from '../src/ui/viewport';

startViewport();

void store.boot();
createRoot(document.getElementById('root')!).render(<App />);
