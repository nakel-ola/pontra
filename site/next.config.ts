import type { NextConfig } from 'next'

const config: NextConfig = {
  poweredByHeader: false,
  // The apt and dnf repositories. Each release carries its own signed copy
  // (scripts/linux-repos.sh), so these point at the latest release's files.
  async redirects() {
    const latest = 'https://github.com/nakel-ola/pontra/releases/latest/download'
    return [
      { source: '/apt/dists/stable/:file(InRelease|Release|Release.gpg)', destination: `${latest}/apt-:file`, permanent: false },
      { source: '/apt/dists/stable/main/binary-amd64/:file(Packages|Packages.gz)', destination: `${latest}/apt-:file`, permanent: false },
      { source: '/apt/pool/:file([^/]+\\.deb)', destination: `${latest}/:file`, permanent: false },
      { source: '/rpm/repodata/:file([^/]+)', destination: `${latest}/rpm-repodata-:file`, permanent: false },
      { source: '/rpm/:file([^/]+\\.rpm)', destination: `${latest}/:file`, permanent: false },
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ]
  },
}

export default config
