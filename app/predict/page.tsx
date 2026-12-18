import type { Metadata } from "next";
import "../predict.css";
import Predict from "../Predict";

export const metadata: Metadata = {
  title: "PathoShield · Escape, tropism and kinetics",
  description:
    "Rank unseen spike mutations for antibody escape, map them onto organ " +
    "receptor profiles and integrate within-host kinetics.",
};

export default function PredictPage() {
  return <Predict />;
}
