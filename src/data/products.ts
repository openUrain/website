import { productsPath, site } from './site';

interface ProductInfo {
  name: string;
  tagline: string;
  headline: [string, string];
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
}

interface Release {
  version: string;
  url: string;
  checksum: string;
  downloads: { platform: string; note: string; href: string }[];
}

export type Product = ProductInfo & (
  | { id: 'zibblu'; release: Release; security: string; hosting: string }
  | { id: 'stratide' }
);

const repo = `${site.github}/Zibblu`;
const version = '0.1.15';
const assets = `${repo}/releases/download/v${version}`;

export const products: Product[] = [
  {
    id: 'zibblu',
    name: 'Zibblu',
    headline: ['Your chats,', 'even offline.'],
    tagline: 'Messaging and file sharing',
    summary: 'Chat with friends, share files and read saved messages offline.',
    icon: '/brand/zibblu.png',
    artwork: {
      src: '/images/showcase/zibblu.png',
      width: 2240,
      height: 1492,
      compact: { src: '/images/showcase/zibblu-compact.png', width: 960, height: 1524 },
      alt: 'Zibblu on Windows with a sample conversation about a book fair and a shared PDF',
      caption: 'Development preview · Sample chat',
    },
    security: `${repo}/blob/main/docs/SECURITY.md`,
    hosting: `${repo}/blob/main/docs/ONLINE_DEPLOYMENT.md`,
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
    headline: ['A-share research.', 'Paper trading only.'],
    tagline: 'A-share research and paper trading',
    summary: 'Paper trading for A-shares on your own PC or server. No real funds or broker connection.',
    icon: '/brand/stratide.png',
    artwork: {
      src: '/images/showcase/stratide.png',
      width: 1440,
      height: 900,
      compact: { src: '/images/showcase/stratide-compact.png', width: 960, height: 1612 },
      alt: 'Stratide dashboard showing a paper account balance and asset curve with synthetic data',
      caption: 'Windows · Simulated data',
    },
  },
];

export function productPath(id: string) {
  return `${productsPath}/${id}`;
}
