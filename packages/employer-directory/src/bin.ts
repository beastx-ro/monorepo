#!/usr/bin/env node
import { main, productionDependencies } from './index.ts';

process.exitCode = await main(process.argv.slice(2), productionDependencies());
