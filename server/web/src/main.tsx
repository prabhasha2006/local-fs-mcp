import { createRoot } from 'react-dom/client';
import { Admin } from './admin';
import './index.css';

const isDevices = location.pathname === '/admin/devices' || location.pathname === '/admin/devices/';
createRoot(document.getElementById('root')!).render(<Admin devicesPage={isDevices} />);


