/** @type {import('next').NextConfig} */
const nextConfig = {
  reactCompiler: true,
  cacheComponents: true,
  partialPrefetching: true,
  cacheLife: {
    accounts: {
      stale: 3600,
      revalidate: 1800,
      expire: 3600,
    },
  },
}

module.exports = nextConfig
