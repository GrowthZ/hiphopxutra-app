import {createRoot} from 'react-dom/client';
import './index.css';
import {initPwa} from './services/pwa';
import {chooseEventTree} from './services/firestore';

initPwa();
// The real event or the rehearsal tree (an admin's switch) and its event settings, decided before anything reads or
// writes data. The app is imported only then: the tournament format is built from those settings when it loads.
chooseEventTree()
  .then(() => import('./App.tsx'))
  .then(({default: App}) => createRoot(document.getElementById('root')!).render(<App />));
