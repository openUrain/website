const headline = ['Building software', 'for real needs.'] as const;

export const site = {
  name: 'openUrain',
  headline,
  tagline: headline.join(' '),
  repositories: 'https://github.com/orgs/openUrain/repositories',
  description: 'openUrain makes software you can run on your own devices and servers. Explore Zibblu and Stratide.',
  catalog: 'Chat and share files with Zibblu. Test A-share strategies with simulated funds in Stratide.',
  github: 'https://github.com/openUrain',
  account: 'https://account.openurain.com/account',
} as const;

export const productsPath = '/products';
