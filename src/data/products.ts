import { productsPath, site } from './site';

export interface Product {
  id: string;
  name: string;
  tagline: string;
  summary: string;
  icon: string;
  artwork: {
    src: string;
    width: number;
    height: number;
    compact: { src: string; width: number; height: number };
    alt: string;
    caption: string;
  };
  features: { id: string; title: string; description: string; link?: { label: string; href: string } }[];
  release?: {
    version: string;
    url: string;
    checksum: string;
    downloads: { platform: string; note: string; href: string }[];
  };
}

const repo = `${site.github}/Zibblu`;
const version = '0.1.15';
const assets = `${repo}/releases/download/v${version}`;

export const products: Product[] = [
  {
    id: 'zibblu',
    name: 'Zibblu',
    tagline: 'Messaging and file sharing',
    summary: 'Chat with your team, share files and read saved messages offline.',
    icon: '/brand/zibblu.png',
    artwork: {
      src: '/images/showcase/zibblu.png',
      width: 1180,
      height: 766,
      compact: { src: '/images/showcase/zibblu-compact.png', width: 960, height: 1240 },
      alt: 'Zibblu on Windows with a sample conversation, a shared itinerary and the message composer',
      caption: 'Windows · Sample conversation',
    },
    features: [
      {
        id: 'experience',
        title: 'Offline access',
        description: 'Read saved chats on the device that received them. A new device won’t sync your full history. Resume file transfers when you reconnect.',
      },
      {
        id: 'private',
        title: 'Private chats on your network',
        description: 'Both people opt in on the same local network. Encrypted texts go directly between devices. If the link drops, the chat stops. Private messages stay out of history, search and cloud AI.',
        link: { label: 'How privacy works', href: `${repo}/blob/main/docs/SECURITY.md` },
      },
      {
        id: 'ai',
        title: 'Ask AI about a chat',
        description: 'In ordinary chats, choose what to share with your AI assistant. Check the provider and the messages or text files it will receive before sending.',
      },
      {
        id: 'self-host',
        title: 'Host your own server',
        description: 'Run Zibblu Online on your server. The server can read ordinary chats because they aren’t end-to-end encrypted.',
        link: { label: 'Self-hosting guide', href: `${repo}/blob/main/docs/ONLINE_DEPLOYMENT.md` },
      },
    ],
    release: {
      version: `v${version}`,
      url: `${repo}/releases/tag/v${version}`,
      checksum: `${assets}/SHA256SUMS`,
      downloads: [
        { platform: 'Windows', note: '10 / 11 · x64 · unsigned EXE', href: `${assets}/Zibblu_${version}_windows-x64_Setup.exe` },
        { platform: 'Linux', note: 'Debian / Ubuntu · amd64 · DEB', href: `${assets}/Zibblu_${version}_linux-amd64.deb` },
        { platform: 'Android', note: 'arm64-v8a · test-signed APK', href: `${assets}/Zibblu_${version}_android-arm64-v8a-debug.apk` },
        { platform: 'iOS', note: '16.4+ · arm64 · unsigned test IPA, requires signing', href: `${assets}/Zibblu_${version}_ios-arm64-unsigned.ipa` },
      ],
    },
  },
  {
    id: 'stratide',
    name: 'Stratide',
    tagline: 'A-share research and paper trading',
    summary: 'Test A-share strategies on your own system. Paper trading only, with simulated funds and no broker connection.',
    icon: '/brand/stratide.png',
    artwork: {
      src: '/images/showcase/stratide.png',
      width: 1440,
      height: 900,
      compact: { src: '/images/showcase/stratide-compact.png', width: 960, height: 1612 },
      alt: 'Stratide dashboard showing a paper account balance and asset curve with synthetic data',
      caption: 'Windows · Simulated trades with sample data',
    },
    features: [
      {
        id: 'research',
        title: 'Study a strategy',
        description: 'Review reports and replay past markets. You decide which strategies to test. Reports can’t activate a strategy or place orders.',
      },
      {
        id: 'paper',
        title: 'Track simulated trades',
        description: 'Match orders to fills and check daily balances, holdings and fees. Replays and observations don’t count as fills.',
      },
      {
        id: 'risk',
        title: 'Risk checks',
        description: 'Risk checks can block a simulated order when data is missing. Gaps in the chart mark unavailable valuations.',
      },
      {
        id: 'deployment',
        title: 'Run it yourself',
        description: 'The Windows app runs locally. On your own cloud server, Linux runs the simulation and keeps the ledger. The Windows remote terminal is for isolated tests only and isn’t in the installer. There’s no hosted sign-up.',
      },
    ],
  },
];

export function productPath(id: string) {
  return `${productsPath}/${id}`;
}
