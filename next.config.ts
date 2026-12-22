import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
  output: "standalone",
};

export default withPayload(nextConfig);
