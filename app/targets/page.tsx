import type { Metadata } from "next";
import "../predict.css";
import "../targets.css";
import Targets from "../Targets";

export const metadata: Metadata = {
  title: "PathoShield · Conserved vulnerability targets",
  description:
    "Rank the spike positions where the virus has no good escape move, to aim " +
    "durable vaccines and therapies, and check an uploaded variant against them.",
};

export default function TargetsPage() {
  return <Targets />;
}
