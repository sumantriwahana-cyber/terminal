/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  // Same-origin proxy so the browser never calls localhost directly:
  // /backend/* -> FastAPI. In production set NEXT_PUBLIC_API_URL to the real API origin instead.
  async rewrites() {
    return [
      { source: "/backend/:path*", destination: process.env.QUANTUM_API_INTERNAL_URL ?? "http://127.0.0.1:8000/:path*" },
    ];
  },
};
export default nextConfig;
