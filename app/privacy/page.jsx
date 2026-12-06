"use client";

import { InfoPage } from "@/components/ui/InfoPage";
import { useLocale } from "@/context/LocaleContext";

const CONTENT = {
  en: {
    eyebrow: "Privacy",
    title: "Privacy Policy",
    subtitle:
      "This policy explains what information Noor AI uses to provide the app experience and how users should think about privacy while using the service.",
    updated: "May 16, 2026",
    sections: [
      {
        title: "Information You Provide",
        body:
          "When you use the chat, the message you type is sent to the backend API so Noor AI can generate a response. Avoid sharing passwords, private documents, payment information, or highly sensitive personal details.",
      },
      {
        title: "App Preferences",
        body:
          "Language and theme preferences may be stored locally in your browser so the app can remember your selected experience.",
      },
      {
        title: "Service Data",
        items: [
          "The app may use a generated user identifier to support chat sessions.",
          "When Khutbah Translator shows the archive notice before you start, NoorAI admins can review your Arabic transcript and translation for up to 24 hours after the session ends. Your starting IP address, a pseudonymous browser reference, and session details are kept for up to 30 days. The archive stores text only.",
          "Prayer-time features may request timing data from the Noor AI backend.",
          "Public assets such as the manifest, sitemap, robots.txt, and llms.txt may be accessed by browsers and crawlers.",
        ],
      },
      {
        title: "Third-Party Systems",
        body:
          "Noor AI is hosted and delivered through web infrastructure such as Vercel and may use backend services to process requests. Those systems may receive technical data needed to serve the app.",
      },
      {
        title: "Contact",
        body: "For privacy questions, contact us at arfinhayet786@gmail.com.",
      },
    ],
  },
  bn: {
    eyebrow: "গোপনীয়তা",
    title: "গোপনীয়তা নীতি",
    subtitle: "Noor AI কী তথ্য ব্যবহার করে এবং সেবা ব্যবহার করার সময় গোপনীয়তা সম্পর্কে কীভাবে ভাববেন তা এখানে ব্যাখ্যা করা হয়েছে।",
    updated: "১৬ মে ২০২৬",
    sections: [
      {
        title: "আপনার প্রদান করা তথ্য",
        body:
          "চ্যাট ব্যবহার করলে আপনার লেখা বার্তা ব্যাকএন্ড API-তে পাঠানো হয়, যাতে Noor AI উত্তর তৈরি করতে পারে। পাসওয়ার্ড, ব্যক্তিগত নথি, পেমেন্ট তথ্য বা অত্যন্ত সংবেদনশীল ব্যক্তিগত তথ্য শেয়ার করবেন না।",
      },
      {
        title: "অ্যাপ পছন্দ",
        body: "ভাষা ও থিম পছন্দ আপনার ব্রাউজারে স্থানীয়ভাবে সংরক্ষণ হতে পারে, যাতে অ্যাপ আপনার নির্বাচিত অভিজ্ঞতা মনে রাখতে পারে।",
      },
      {
        title: "সেবা-সংক্রান্ত তথ্য",
        items: [
          "চ্যাট সেশন সমর্থনের জন্য অ্যাপ একটি জেনারেটেড user identifier ব্যবহার করতে পারে।",
          "খুতবা অনুবাদ শুরুর আগে সংরক্ষণের বিজ্ঞপ্তি দেখানো হলে, সেশন শেষ হওয়ার পর ২৪ ঘণ্টা পর্যন্ত NoorAI-এর প্রশাসকেরা আরবি প্রতিলিপি ও অনুবাদ দেখতে পারবেন। সেশন শুরুর আইপি ঠিকানা, ব্রাউজারের একটি ছদ্মনামভিত্তিক শনাক্তকারী ও সেশনের তথ্য সর্বোচ্চ ৩০ দিন রাখা হয়। আর্কাইভে শুধু লেখা সংরক্ষিত হয়।",
          "নামাজের সময় ফিচার Noor AI ব্যাকএন্ড থেকে সময়সূচি ডেটা আনতে পারে।",
          "manifest, sitemap, robots.txt এবং llms.txt-এর মতো পাবলিক ফাইল ব্রাউজার ও ক্রলার দ্বারা অ্যাক্সেস হতে পারে।",
        ],
      },
      {
        title: "তৃতীয় পক্ষের সিস্টেম",
        body:
          "Noor AI Vercel-এর মতো ওয়েব অবকাঠামোর মাধ্যমে হোস্ট ও পরিবেশিত হয় এবং অনুরোধ প্রক্রিয়াকরণে ব্যাকএন্ড সেবা ব্যবহার করতে পারে। এসব সিস্টেম অ্যাপ চালাতে প্রয়োজনীয় প্রযুক্তিগত তথ্য পেতে পারে।",
      },
      {
        title: "যোগাযোগ",
        body: "গোপনীয়তা সম্পর্কিত প্রশ্ন থাকলে arfinhayet786@gmail.com ঠিকানায় যোগাযোগ করুন।",
      },
    ],
  },
  ur: {
    eyebrow: "رازداری",
    title: "رازداری کی پالیسی",
    subtitle:
      "یہ پالیسی وضاحت کرتی ہے کہ Noor AI ایپ کا تجربہ فراہم کرنے کے لیے کون سی معلومات استعمال کرتا ہے اور سروس استعمال کرتے وقت صارفین کو رازداری کے بارے میں کیسے سوچنا چاہیے۔",
    updated: "۱۶ مئی ۲۰۲۶",
    sections: [
      {
        title: "آپ کی فراہم کردہ معلومات",
        body:
          "جب آپ چیٹ استعمال کرتے ہیں تو آپ کا لکھا ہوا پیغام بیک اینڈ API کو بھیجا جاتا ہے تاکہ Noor AI جواب تیار کر سکے۔ پاس ورڈ، ذاتی دستاویزات، ادائیگی کی معلومات یا انتہائی حساس ذاتی تفصیلات شیئر کرنے سے گریز کریں۔",
      },
      {
        title: "ایپ کی ترجیحات",
        body:
          "زبان اور تھیم کی ترجیحات آپ کے براؤزر میں مقامی طور پر محفوظ ہو سکتی ہیں تاکہ ایپ آپ کا منتخب کردہ تجربہ یاد رکھ سکے۔",
      },
      {
        title: "سروس ڈیٹا",
        items: [
          "چیٹ سیشنز کے لیے ایپ ایک خودکار طور پر تیار کردہ user identifier استعمال کر سکتی ہے۔",
          "اگر خطبہ مترجم شروع کرنے سے پہلے محفوظ کرنے کی اطلاع دکھائے تو NoorAI کے منتظمین سیشن ختم ہونے کے بعد ۲۴ گھنٹے تک عربی متن اور ترجمہ دیکھ سکتے ہیں۔ ابتدائی آئی پی پتہ، براؤزر کا عرفی شناختی حوالہ اور سیشن کی تفصیلات ۳۰ دن تک رکھی جاتی ہیں۔ آرکائیو میں صرف متن محفوظ ہوتا ہے۔",
          "نماز کے اوقات کا فیچر Noor AI بیک اینڈ سے اوقات کا ڈیٹا حاصل کر سکتا ہے۔",
          "manifest، sitemap، robots.txt اور llms.txt جیسی عوامی فائلوں تک براؤزرز اور کرالرز رسائی حاصل کر سکتے ہیں۔",
        ],
      },
      {
        title: "فریق ثالث کے سسٹمز",
        body:
          "Noor AI کو Vercel جیسے ویب انفراسٹرکچر کے ذریعے ہوسٹ اور فراہم کیا جاتا ہے اور درخواستوں کی پروسیسنگ کے لیے بیک اینڈ سروسز استعمال ہو سکتی ہیں۔ ان سسٹمز کو ایپ چلانے کے لیے ضروری تکنیکی ڈیٹا موصول ہو سکتا ہے۔",
      },
      {
        title: "رابطہ",
        body: "رازداری سے متعلق سوالات کے لیے arfinhayet786@gmail.com پر رابطہ کریں۔",
      },
    ],
  },
  ar: {
    eyebrow: "الخصوصية",
    title: "سياسة الخصوصية",
    subtitle:
      "توضح هذه السياسة المعلومات التي يستخدمها Noor AI لتقديم تجربة التطبيق، وكيف ينبغي للمستخدمين التفكير في الخصوصية أثناء استخدام الخدمة.",
    updated: "١٦ مايو ٢٠٢٦",
    sections: [
      {
        title: "المعلومات التي تقدمها",
        body:
          "عند استخدام المحادثة، تُرسل الرسالة التي تكتبها إلى واجهة برمجة التطبيقات الخلفية ليتمكن Noor AI من توليد الرد. تجنّب مشاركة كلمات المرور أو المستندات الخاصة أو معلومات الدفع أو التفاصيل الشخصية شديدة الحساسية.",
      },
      {
        title: "تفضيلات التطبيق",
        body:
          "قد تُحفظ تفضيلات اللغة والسمة محليًا في متصفحك ليتذكر التطبيق التجربة التي اخترتها.",
      },
      {
        title: "بيانات الخدمة",
        items: [
          "قد يستخدم التطبيق معرّف مستخدم مولّدًا تلقائيًا لدعم جلسات المحادثة.",
          "عندما يعرض مترجم الخطبة إشعار الحفظ قبل البدء، يمكن لمشرفي NoorAI مراجعة التفريغ العربي وترجمته لمدة تصل إلى ٢٤ ساعة بعد انتهاء الجلسة. يُحتفظ بعنوان IP عند البدء ومعرّف مستعار للمتصفح وبيانات الجلسة لمدة تصل إلى ٣٠ يومًا. يحتوي الأرشيف على النص فقط.",
          "قد تطلب ميزة مواقيت الصلاة بيانات التوقيت من خادم Noor AI.",
          "قد تصل المتصفحات وبرامج الزحف إلى الملفات العامة مثل manifest وsitemap وrobots.txt وllms.txt.",
        ],
      },
      {
        title: "أنظمة الأطراف الثالثة",
        body:
          "يُستضاف Noor AI ويُقدَّم عبر بنية تحتية للويب مثل Vercel، وقد يستخدم خدمات خلفية لمعالجة الطلبات. قد تتلقى تلك الأنظمة البيانات التقنية اللازمة لتشغيل التطبيق.",
      },
      {
        title: "التواصل",
        body: "للأسئلة المتعلقة بالخصوصية، تواصل معنا على arfinhayet786@gmail.com.",
      },
    ],
  },
};

export default function PrivacyPage() {
  const { lang } = useLocale();
  return <InfoPage {...CONTENT[lang]} />;
}
