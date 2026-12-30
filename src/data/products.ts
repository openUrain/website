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
  | { id: 'stratide'; dashboard: string; windows: { version: string; url: string } }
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
const stratideVersion = '0.4.0';

export const weeklyAiAllowance = 'In supported versions, Stratide and Zibblu share your openUrain account’s weekly AI allowance. Both apps show the percentage left as a whole number. You’ll see 0% only when none is available.';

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
    summary: 'Test A-share strategies with simulated funds. Track holdings, trades and fees on the web or on Windows.',
    dashboard: 'https://stratide.openurain.com/',
    windows: {
      version: `v${stratideVersion}`,
      url: `${site.github}/Stratide/releases/download/v${stratideVersion}/Stratide-Setup-${stratideVersion}-x64.exe`,
    },
    icon: '/brand/stratide.png',
    artwork: {
      src: '/images/showcase/stratide.png',
      width: 2880,
      height: 1800,
      compact: { src: '/images/showcase/stratide-compact.png', width: 780, height: 1688 },
      alt: 'Stratide Web Dashboard with a sample equity curve and a breakdown of holdings, available cash and reserved cash',
    },
  },
];

export function productPath(id: string) {
  return `${productsPath}/${id}`;
}
