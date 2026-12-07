/** @type {import('next').NextConfig} */
const nextConfig = {
  // pdfjs is a Node-only reader for mileage PDFs. Bundling it breaks the build.
  experimental: {
    serverComponentsExternalPackages: ["pdfjs-dist"],
  },
};
export default nextConfig;
