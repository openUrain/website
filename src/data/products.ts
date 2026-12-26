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
  };
}

interface Release {
  builds: { version: string; url: string; checksum: string }[];
  downloads: { platform: string; version: string; note: string; href: string }[];
}

export type Product = ProductInfo & (
  | { id: 'zibblu'; release: Release; security: string; hosting: string }
  | { id: 'stratide' }
  | { id: 'lock'; release: { version: string; installer: string; checksum: string; sha256: string } }
);

const repo = `${site.github}/Zibblu`;
function build(version: string, checksums = 'SHA256SUMS') {
  const assets = `${repo}/releases/download/v${version}`;
  return {
    version: 'v' + version,
    url: `${repo}/releases/tag/v${version}`,
    checksum: `${assets}/${checksums}`,
    file: (suffix: string) => `${assets}/Zibblu_${version}_${suffix}`,
  };
}
const windows = build('0.1.20');
const crossPlatform = build('0.1.16');

const lockVersion = '1.3.1';
const lockDownloads = `https://download.openurain.com/lock/windows/v${lockVersion}`;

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
    },
    security: `${repo}/blob/main/docs/SECURITY.md`,
    hosting: `${repo}/blob/main/docs/ONLINE_DEPLOYMENT.md`,
    release: {
      builds: [windows, crossPlatform],
      downloads: [
        { platform: 'Windows', version: windows.version, note: '10 / 11 · x64 · unsigned EXE', href: windows.file('windows-x64_Setup.exe') },
        { platform: 'Linux', version: crossPlatform.version, note: 'Debian / Ubuntu · amd64 · DEB', href: crossPlatform.file('linux-amd64.deb') },
        { platform: 'Android', version: crossPlatform.version, note: 'arm64-v8a · test-signed APK. Back up chats before uninstalling.', href: crossPlatform.file('android-arm64-v8a-debug.apk') },
        { platform: 'iOS', version: crossPlatform.version, note: '16.4+ · arm64 · unsigned test IPA · sign to install', href: crossPlatform.file('ios-arm64-unsigned.ipa') },
      ],
    },
  },
  {
    id: 'stratide',
    name: 'Stratide',
    headline: ['A-share research.', 'Paper trading only.'],
    tagline: 'A-share research and paper trading',
    summary: 'Test A-share strategies with simulated funds on Windows or in the cloud. No broker connection.',
    icon: '/brand/stratide.png',
    artwork: {
      src: '/images/showcase/stratide.png',
      width: 1440,
      height: 900,
      compact: { src: '/images/showcase/stratide-compact.png', width: 960, height: 1612 },
      alt: 'Stratide dashboard showing a paper account balance and asset curve with synthetic data',
    },
  },
  {
    id: 'lock',
    name: 'Lock 账本',
    headline: ['Your JX3 collection.', 'Your cost per item.'],
    tagline: 'Local JX3 cosmetic trade ledger',
    summary: 'Track JX3 cosmetic purchases and sales on Windows. Compare what you paid with recent listings, even when you’re offline.',
    icon: '/brand/lock.png',
    artwork: {
      src: '/images/showcase/lock.png',
      width: 1280,
      height: 800,
      compact: { src: '/images/showcase/lock.png', width: 1280, height: 800 },
      alt: 'Lock 账本 showing six sample JX3 holdings, their cost, lowest listings and 30-day reference values',
    },
    release: {
      version: lockVersion,
      installer: `${lockDownloads}/LockLedgerSetup-${lockVersion}.exe`,
      checksum: `${lockDownloads}/SHA256SUMS.txt`,
      sha256: 'd041917a0ace231c7d2b96620e1b8f9ae5e11517dce2043618d712745677d4a7',
    },
  },
];

export function productPath(id: string) {
  return `${productsPath}/${id}`;
}
