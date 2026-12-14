import React from 'react';
import ReactDOM from 'react-dom/client';
import { getShareClientLocation } from './utils/shareClient';
import { installShareReferrerPolicy, parseShareRoute } from './utils/shareUrls';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Could not find root element to mount to');
const root = ReactDOM.createRoot(rootElement);
installShareReferrerPolicy();

// Resolve before importing the authenticated application or its private modules.
async function mountRoute() {
    try {
        const config = getShareClientLocation();
        const route = parseShareRoute(location.pathname, config);
        if (route) {
            if (route.kind === 'invalid_share') {
                const { SharePageStatus } = await import('./components/share/PublicShareView');
                root.render(<SharePageStatus text="分享无效" />);
            } else {
                const { PublicSharePage } = await import('./components/share/PublicSharePage');
                root.render(<React.StrictMode><PublicSharePage key={route.token} token={route.token} /></React.StrictMode>);
            }
            return;
        }
        const { default: App } = await import('./App');
        root.render(<React.StrictMode><App /></React.StrictMode>);
    } catch {
        root.render(<main className="min-h-[100dvh] grid place-items-center bg-slate-50 text-slate-500"><p role="alert">分享暂不可用</p></main>);
    }
}
void mountRoute();
