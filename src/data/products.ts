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
      caption: 'Windows · Sample chat',
    },
    features: [
      {
        id: 'experience',
        title: 'Offline access',
        description: 'Read saved messages on the same device. New devices won’t sync your full history. Resume file transfers when you reconnect.',
      },
      {
        id: 'private',
        title: 'Private chats on your network',
        description: 'Both people opt in on the same local network. Encrypted texts go directly between devices. If the link drops, the chat stops. Private messages stay out of history, search and cloud AI.',
        link: { label: 'How privacy works', href: `${repo}/blob/main/docs/SECURITY.md` },
      },
      {
        id: 'ai',
        title: 'Choose what AI sees',
        description: 'In ordinary chats, select messages or text files for AI. Review what you’re sending and which provider will receive it.',
      },
      {
        id: 'self-host',
        title: 'Host your own server',
        description: 'Run Zibblu Online yourself. Ordinary chats aren’t end-to-end encrypted, so the server can read them.',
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
        { platform: 'iOS', note: '16.4+ · arm64 · unsigned test IPA · sign to install', href: `${assets}/Zibblu_${version}_ios-arm64-unsigned.ipa` },
      ],
    },
  },
  {
    id: 'stratide',
    name: 'Stratide',
    tagline: 'A-share research and paper trading',
    summary: 'Paper trading for A-shares on your own system. Simulated funds only. No broker connection.',
    icon: '/brand/stratide.png',
    artwork: {
      src: '/images/showcase/stratide.png',
      width: 1440,
      height: 900,
      compact: { src: '/images/showcase/stratide-compact.png', width: 960, height: 1612 },
      alt: 'Stratide dashboard showing a paper account balance and asset curve with synthetic data',
      caption: 'Windows · Simulated data',
    },
    features: [
      {
        id: 'research',
        title: 'Study a strategy',
        description: 'Replay past markets and review research reports. Reports can’t activate strategies or place orders.',
      },
      {
        id: 'paper',
        title: 'Track simulated trades',
        description: 'Match orders to fills. Check daily balances, holdings and fees. Replays and observations don’t count as fills.',
      },
      {
        id: 'risk',
        title: 'Risk checks',
        description: 'Missing data can block a simulated order. Gaps in the chart show when a valuation is unavailable.',
      },
      {
        id: 'deployment',
        title: 'Run it yourself',
        description: 'Run the app on Windows, or run the simulation and ledger on your own Linux cloud server. There’s no hosted sign-up. The Windows remote terminal is for isolated tests only and isn’t in the installer.',
      },
    ],
  },
];

export function productPath(id: string) {
  return `${productsPath}/${id}`;
}
