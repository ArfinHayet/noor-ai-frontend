"use client";

import { useId, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useLocale } from "@/context/LocaleContext";
import { useTheme } from "@/context/ThemeContext";
import steps from "./steps.json";
import localizedSteps from "./localized-steps.json";
import umrahCompletion from "./umrah-completion.json";
import styles from "./PilgrimageGuide.module.css";

const tabs = ["hajj", "umrah"];
const MotionArticle = motion.article;
const dragBounds = { left: 0, right: 0 };
const still = { x: 0, opacity: 1 };
const numberLocales = { ar: "ar-u-nu-arab", ur: "ur-u-nu-arabext" };
const hajjHaircutIndex = 8;

function getGuideSteps(tab, lang) {
  const translated = localizedSteps[lang];
  const hajj = translated ? steps.map((step, index) => ({ ...step, ...translated[index] })) : steps;
  if (tab === "hajj") return hajj;

  const [ihram, tawaf, sai] = hajj;
  return [
    ihram,
    tawaf,
    { ...sai, note: undefined },
    { ...hajj[hajjHaircutIndex], ...umrahCompletion[lang] },
  ];
}

function GuideCarousel({ tab }) {
  const { lang, dir, t } = useLocale();
  const [{ index, direction }, setStep] = useState({ index: 0, direction: 1 });
  const reduceMotion = useReducedMotion();
  const isHajj = tab === "hajj";
  const deck = getGuideSteps(tab, lang);
  const step = deck[index];
  const isFirst = index === 0;
  const isLast = index === deck.length - 1;
  const forward = dir === "rtl" ? -1 : 1;
  const { format } = new Intl.NumberFormat(numberLocales[lang] ?? lang);
  const stepNumber = format(index + 1);
  const total = format(deck.length);
  const stepLabel = t("pilgrimageStepCount").replace("{step}", stepNumber).replace("{total}", total);

  function goTo(requestedIndex) {
    setStep((current) => {
      const target = Math.max(0, Math.min(deck.length - 1, requestedIndex));
      if (target === current.index) return current;
      return { index: target, direction: Math.sign(target - current.index) };
    });
  }

  function handleDragEnd(_, { offset }) {
    if (Math.abs(offset.x) >= 48 && Math.abs(offset.x) > 1.5 * Math.abs(offset.y)) {
      goTo(index + (offset.x < 0 ? forward : -forward));
    }
  }

  function handleNavigationKey(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    goTo(index + (event.key === "ArrowRight" ? forward : -forward));
  }

  const variants = {
    enter: (dir) => reduceMotion ? still : { x: dir * 42, opacity: 0 },
    active: still,
    exit: (dir) => reduceMotion ? still : { x: -dir * 42, opacity: 0 },
  };

  return (
    <div className={styles.carousel}>
      <header>
        {isHajj && <p className={styles.eyebrow}>{t("pilgrimageHajjType")}</p>}
        <h2 className={styles.heading}>{t(isHajj ? "hajjGuideTitle" : "umrahGuideTitle")}</h2>
      </header>

      <label className={styles.jump}>
        <span>{t("pilgrimageGoToStep")}</span>
        <select value={index} onChange={(event) => goTo(Number(event.target.value))}>
          {deck.map(({ image, title }, position) => (
            <option key={image} value={position}>
              {format(position + 1)}. {title}
            </option>
          ))}
        </select>
      </label>

      <div className={styles.deck}>
        <AnimatePresence initial={false} mode="wait" custom={direction * forward}>
          <MotionArticle
            key={step.image}
            custom={direction * forward}
            variants={variants}
            initial="enter"
            animate="active"
            exit="exit"
            transition={{ duration: reduceMotion ? 0 : 0.2 }}
            drag="x"
            dragConstraints={dragBounds}
            dragElastic={reduceMotion ? 0 : 0.2}
            dragMomentum={false}
            onDragEnd={handleDragEnd}
            className={styles.card}
          >
            <div className={styles.artwork}>
              <Image src={step.image} alt={step.alt} width={358} height={358} unoptimized draggable={false} />
            </div>
            <div className={styles.copy}>
              <p className={styles.eyebrow}>{isHajj ? step.date : stepLabel}</p>
              <h3 className={styles.cardTitle}>{step.title}</h3>
              <p className={styles.location}>{step.location}</p>
              <p className={styles.instruction}>{step.instruction}</p>
              {step.note && <p className={styles.note}>{step.note}</p>}
            </div>
          </MotionArticle>
        </AnimatePresence>
      </div>

      <nav className={styles.navigation} aria-label={t("pilgrimageNavigation")} onKeyDown={handleNavigationKey}>
        <button type="button" disabled={isFirst} onClick={() => goTo(index - 1)}>
          <span aria-hidden="true" dir="ltr">{forward === 1 ? "←" : "→"}</span> {t("pilgrimagePrevious")}
        </button>
        <span className={styles.count} aria-hidden="true" dir="ltr">
          <bdi dir="ltr">{stepNumber}</bdi> / <bdi dir="ltr">{total}</bdi>
        </span>
        <button type="button" disabled={isLast} onClick={() => goTo(index + 1)}>
          {t("pilgrimageNext")} <span aria-hidden="true" dir="ltr">{forward === 1 ? "→" : "←"}</span>
        </button>
      </nav>
      <div className={styles.progress} aria-hidden="true">
        {deck.map(({ image }, position) => (
          <span key={image} data-complete={position <= index ? "" : undefined} />
        ))}
      </div>
      <p className={styles.srOnly} role="status">
        {stepLabel}. {step.title}.
      </p>
    </div>
  );
}

export default function PilgrimageGuide() {
  const [selected, setSelected] = useState(0);
  const tabRefs = useRef([]);
  const id = useId();
  const { lang, dir, font, t } = useLocale();
  const { dark, theme } = useTheme();

  function handleTabKey(event, index) {
    const forward = dir === "rtl" ? -1 : 1;
    let next;

    switch (event.key) {
      case "ArrowRight":
        next = (index + forward + tabs.length) % tabs.length;
        break;
      case "ArrowLeft":
        next = (index - forward + tabs.length) % tabs.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = tabs.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    setSelected(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div
      className={styles.page}
      lang={lang}
      dir={dir}
      style={{
        colorScheme: dark ? "dark" : "light",
        fontFamily: font,
        "--guide-heading-font": lang === "en" ? "Georgia, serif" : font,
        "--guide-bg": theme.bg,
        "--guide-surface": theme.bgSec,
        "--guide-raised": theme.bgTer,
        "--guide-line": theme.borderMed,
        "--guide-text": theme.text,
        "--guide-muted": theme.textSec,
        "--guide-accent": theme.accent,
        "--guide-tint": theme.accentBg,
        "--guide-on-accent": dark ? theme.bg : theme.bgSec,
      }}
    >
      <div className={styles.guide}>
        <div className={styles.tabs} role="tablist" aria-label={t("hajjUmrah")}>
          {tabs.map((tab, index) => (
            <button
              key={tab}
              ref={(element) => { tabRefs.current[index] = element; }}
              type="button"
              id={`${id}-${tab}-tab`}
              role="tab"
              aria-selected={selected === index}
              aria-controls={`${id}-${tab}-panel`}
              tabIndex={selected === index ? 0 : -1}
              onClick={() => setSelected(index)}
              onKeyDown={(event) => handleTabKey(event, index)}
            >
              {t(`${tab}Tab`)}
            </button>
          ))}
        </div>
        {tabs.map((tab, index) => (
          <div
            key={tab}
            id={`${id}-${tab}-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-${tab}-tab`}
            hidden={selected !== index}
          >
            <GuideCarousel tab={tab} />
          </div>
        ))}
      </div>
    </div>
  );
}
