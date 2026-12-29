import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://cntrs.github.io',
  base: '/git-flow-cli',
  integrations: [
    starlight({
      title: 'gfc',
      description:
        'Local-first Git branch strategy CLI built for humans and AI agents.',
      favicon: '/favicon.svg',
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/CNTRS/git-flow-cli',
        },
      ],
      customCss: ['./src/styles/starlight-custom.css'],
      sidebar: [
        {
          label: 'Start Here',
          items: [
            { label: 'Getting Started', slug: 'docs/getting-started' },
            { label: 'Configuration (.gfc.json)', slug: 'docs/configuration' },
          ],
        },
        {
          label: 'Branching Strategies',
          items: [
            { label: 'Overview & Step Runner', slug: 'docs/strategies/overview' },
            { label: 'Trunk-Based', slug: 'docs/strategies/trunk' },
            { label: 'Gitflow', slug: 'docs/strategies/gitflow' },
            { label: 'Oneflow', slug: 'docs/strategies/oneflow' },
          ],
        },
        {
          label: 'Workflows',
          items: [
            {
              label: 'Conflict Recovery (continue / abort)',
              slug: 'docs/conflict-recovery',
            },
          ],
        },
        {
          label: 'AI Agent Integration',
          items: [
            { label: 'Agent Discovery & Protocol', slug: 'docs/ai-agents/overview' },
            { label: 'JSON Contract & Schemas', slug: 'docs/ai-agents/json-contract' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { label: 'CLI Commands & Flags', slug: 'docs/reference/commands' },
            { label: 'Error Codes Catalog', slug: 'docs/reference/error-codes' },
          ],
        },
      ],
    }),
  ],
});
