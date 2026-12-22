import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initWebVitalsMonitoring } from './utils/webVitals';

initWebVitalsMonitoring();
createRoot(document.getElementById('root')!).render(<App />);
