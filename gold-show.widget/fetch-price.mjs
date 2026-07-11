#!/usr/bin/env node

import { runPriceFetch } from "./lib/price.mjs";

console.log(JSON.stringify(await runPriceFetch()));
