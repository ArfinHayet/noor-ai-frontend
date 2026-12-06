import { notFound } from "next/navigation";
import { KhutbahTranslator } from "@/features/khutbah/KhutbahTranslator";
import styles from "@/features/khutbah/translator.module.css";

export const metadata = {
  title: "NoorAI Live — Khutbah Translator",
  description: "Read live translations of Arabic khutbahs in Bengali, English, or Urdu.",
  robots: { index: false, follow: true },
};

export default function KhutbahPage() {
  if (process.env.NEXT_PUBLIC_KHUTBAH_ENABLED !== "true") notFound();
  return (
    <div className={styles.scrollArea}>
      <KhutbahTranslator />
    </div>
  );
}
