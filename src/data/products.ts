import { productsPath, site } from './site';

export interface Product {
  id: string;
  name: string;
  tagline: string;
  summary: string;
  icon: string;
  artwork: { src: string; width: number; height: number; alt: string; caption: string };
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
    summary: 'Keep your chat history on your device. Share files across a team, or start a private text chat on the same local network.',
    icon: '/brand/zibblu.png',
    artwork: {
      src: '/images/showcase/zibblu.png',
      width: 1180,
      height: 766,
      alt: 'Zibblu on Windows with a conversation list, a shared itinerary and the message composer',
      caption: 'Windows · Sample conversation',
    },
    features: [
      {
        id: 'experience',
        title: 'Your conversations, close at hand',
        description: 'Read messages already delivered to this device, even when you’re offline. When a file transfer stops, resume it and verify the download. A new device won’t automatically inherit your full chat history.',
      },
      {
        id: 'private',
        title: 'Private chats stay on the LAN',
        description: 'Both people opt in to a separate, encrypted text session. Messages travel directly between devices. If the connection drops, there’s no server fallback. The session stays out of local history, search and cloud AI.',
        link: { label: 'How privacy works', href: `${repo}/blob/main/docs/SECURITY.md` },
      },
      {
        id: 'ai',
        title: 'Choose what to share with AI',
        description: 'Ask a configured assistant about an ordinary conversation. Review the provider and context before sending. Depending on the client and permissions, the assistant can search the current chat or use messages and text files you select.',
      },
      {
        id: 'self-host',
        title: 'Use your own server',
        description: 'Run Zibblu Online with PostgreSQL on your infrastructure. The server handles ordinary messages and can read their contents. Ordinary chats are not end-to-end encrypted.',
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
    tagline: 'Personal research and paper trading',
    summary: 'Study A-share strategies and review simulated orders on a personal deployment. Paper-only simulation, with no broker connection or real money.',
    icon: '/brand/stratide.png',
    artwork: {
      src: '/images/showcase/stratide.png',
      width: 1440,
      height: 900,
      alt: 'Stratide Paper dashboard with a synthetic test balance, asset curve, positions and recent fills',
      caption: 'Windows · Synthetic paper trading data',
    },
    features: [
      {
        id: 'research',
        title: 'From a question to a strategy',
        description: 'Review research reports, historical replays and gaps in the data before deciding which strategy to test. Research results can’t place orders or activate a strategy on their own.',
      },
      {
        id: 'paper',
        title: 'Follow each simulated order',
        description: 'Compare orders with fills and inspect the daily ledger. Track cash, holdings, fees and drawdown separately. Historical replays and forward observations are distinct from simulated fills.',
      },
      {
        id: 'risk',
        title: 'Check risk before execution',
        description: 'The risk engine checks orders before they reach the paper ledger. Missing evidence can block a trade. A missing valuation leaves a gap in the chart.',
      },
      {
        id: 'deployment',
        title: 'One personal workspace',
        description: 'The Windows workstation runs locally. In the personal cloud architecture, a Linux host runs the simulation and owns the ledger. The Windows remote terminal connects to that host. Remote access is for isolated testing and is not included in the local installer. There is no public hosted sign-up.',
      },
    ],
  },
];

export function productPath(id: string) {
  return `${productsPath}/${id}`;
}
