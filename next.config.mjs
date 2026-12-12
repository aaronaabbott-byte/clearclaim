/** @type {import('next').NextConfig} */
const nextConfig = {
  // pdfjs is a Node-only reader for mileage PDFs. Bundling it breaks the build.
  experimental: {
    serverComponentsExternalPackages: ["pdfjs-dist"],
    // pdfjs loads its worker by a dynamic path; make sure deploys include it.
    outputFileTracingIncludes: { "/api/parse-mileage": ["./node_modules/pdfjs-dist/legacy/build/**"] },
  },
};
export default nextConfig;
