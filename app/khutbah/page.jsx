import { notFound } from "next/navigation";
import { KhutbahTranslator } from "@/features/khutbah/KhutbahTranslator";

export const metadata = {
  title: "NoorAI Live — Khutbah Translator",
  description: "Read live translations of Arabic khutbahs in Bengali, English, or Urdu.",
  robots: { index: false, follow: true },
};

export default function KhutbahPage() {
  if (process.env.NEXT_PUBLIC_KHUTBAH_ENABLED !== "true") notFound();
  return <KhutbahTranslator />;
}
