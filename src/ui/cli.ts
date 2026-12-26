import { Command } from 'commander';
import pkg from '../../package.json' with { type: 'json' };

const program = new Command();

program
  .name('gfc')
  .description(
    'A CLI tool for branch strategy management built for humans and AI agents.',
  )
  .version(pkg.version);

program.parse();
