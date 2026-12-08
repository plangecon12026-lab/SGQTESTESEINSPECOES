import type { Metadata } from "next";
import ReportApp from "../report-app";
import PlatformShell from "../platform-shell";

export const metadata: Metadata = {
  title: "Novo Relatório | Engenharia & Qualidade",
  description: "Emissão de relatório de inspeção de engenharia e qualidade.",
};

export default function NewReportPage() {
  return <PlatformShell current="engineering"><ReportApp /></PlatformShell>;
}
