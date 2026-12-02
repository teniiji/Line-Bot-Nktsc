// Response headers for every page and API route.
//
// The dashboard holds members' financial and contact records, so:
// - it may not be framed by another site (clickjacking): X-Frame-Options and
//   CSP frame-ancestors;
// - files are not sniffed into another type: X-Content-Type-Options;
// - links out of it do not carry its URLs: Referrer-Policy;
// - search engines may not index it, even if a URL leaks: X-Robots-Tag;
// - no camera, microphone or location.
// The Content-Security-Policy is deliberately narrow (framing, plugins,
// <base>, form targets): a script/style policy would have to allow Next's
// inline bootstrap and the PDF reader's worker, and gets its own change.
const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

module.exports = nextConfig;
