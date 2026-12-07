import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js'

export default function config(phase) {
  return {
    distDir: phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next',
    outputFileTracingIncludes: {
      '/': ['./lib/seed.json'],
      '/sample/*': ['./private/products/**/*'],
    },
    experimental: { cpus: 2 },
  }
}
