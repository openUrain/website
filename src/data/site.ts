const headline = ['Building software', 'for real needs.'] as const;

export const site = {
  name: 'openUrain',
  headline,
  tagline: headline.join(' '),
  repositories: 'https://github.com/orgs/openUrain/repositories',
  description: 'openUrain makes software you can run on your own devices and servers. Explore Zibblu, Stratide and Lock 账本.',
  catalog: 'Chat and share files with Zibblu. Test A-share strategies with simulated funds in Stratide. Track JX3 trades with Lock 账本.',
  github: 'https://github.com/openUrain',
  account: '/account',
} as const;

export const productsPath = '/products';
