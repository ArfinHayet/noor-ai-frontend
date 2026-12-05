"use client";

import { useId, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useLocale } from "@/context/LocaleContext";
import { useTheme } from "@/context/ThemeContext";
import steps from "./steps.json";
import styles from "./PilgrimageGuide.module.css";

const tabs = ["hajj", "umrah"];
const MotionArticle = motion.article;
const dragBounds = { left: 0, right: 0 };
const still = { x: 0, opacity: 1 };

function HajjCarousel() {
  const [{ index, direction }, setStep] = useState({ index: 0, direction: 1 });
  const reduceMotion = useReducedMotion();
  const step = steps[index];
  const isFirst = index === 0;
  const isLast = index === steps.length - 1;

  function goTo(requestedIndex) {
    setStep((current) => {
      const target = Math.max(0, Math.min(steps.length - 1, requestedIndex));
      if (target === current.index) return current;
      return { index: target, direction: Math.sign(target - current.index) };
    });
  }

  function handleDragEnd(_, { offset }) {
    if (Math.abs(offset.x) >= 48 && Math.abs(offset.x) > 1.5 * Math.abs(offset.y)) {
      goTo(index + (offset.x < 0 ? 1 : -1));
    }
  }

  function handleNavigationKey(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    goTo(index + (event.key === "ArrowRight" ? 1 : -1));
  }

  const variants = {
    enter: (dir) => reduceMotion ? still : { x: dir * 42, opacity: 0 },
    active: still,
    exit: (dir) => reduceMotion ? still : { x: -dir * 42, opacity: 0 },
  };

  return (
    <div className={styles.carousel} lang="en" dir="ltr">
      <header>
        <p className={styles.eyebrow}>Hajj Tamattuʿ</p>
        <h2 className={styles.heading}>Hajj, step by step</h2>
      </header>

      <label className={styles.jump}>
        <span>Go to step</span>
        <select value={index} onChange={(event) => goTo(Number(event.target.value))}>
          {steps.map(({ image, title }, position) => (
            <option key={image} value={position}>{position + 1}. {title}</option>
          ))}
        </select>
      </label>

      <div className={styles.deck}>
        <AnimatePresence initial={false} mode="wait" custom={direction}>
          <MotionArticle
            key={step.image}
            custom={direction}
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
              <p className={styles.eyebrow}>{step.date}</p>
              <h3 className={styles.cardTitle}>{step.title}</h3>
              <p className={styles.location}>{step.location}</p>
              <p className={styles.instruction}>{step.instruction}</p>
              {step.note && <p className={styles.note}>{step.note}</p>}
            </div>
          </MotionArticle>
        </AnimatePresence>
      </div>

      <nav className={styles.navigation} aria-label="Hajj card navigation" onKeyDown={handleNavigationKey}>
        <button type="button" disabled={isFirst} onClick={() => goTo(index - 1)}>
          <span aria-hidden="true">←</span> Previous
        </button>
        <span className={styles.count} aria-hidden="true">{index + 1} / {steps.length}</span>
        <button type="button" disabled={isLast} onClick={() => goTo(index + 1)}>
          Next <span aria-hidden="true">→</span>
        </button>
      </nav>
      <div className={styles.progress} aria-hidden="true">
        {steps.map(({ image }, position) => (
          <span key={image} data-complete={position <= index ? "" : undefined} />
        ))}
      </div>
      <p className={styles.srOnly} role="status">
        Step {index + 1} of {steps.length}. {step.title}.
      </p>
    </div>
  );
}

function UmrahGuide() {
  return (
    <div className={styles.umrah} lang="en" dir="ltr">
      <h2 className={styles.heading}>Umrah, step by step</h2>
      <ol className={styles.umrahSteps}>
        {steps.slice(0, 3).map(({ image, title, instruction, note }) => (
          <li key={image}>
            <h3>{title}</h3>
            <p>{instruction}</p>
            {note && <p className={styles.note}>{note}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

export default function PilgrimageGuide() {
  const [selected, setSelected] = useState(0);
  const tabRefs = useRef([]);
  const id = useId();
  const { dir, t } = useLocale();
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
      style={{
        colorScheme: dark ? "dark" : "light",
        "--guide-bg": theme.bg,
        "--guide-surface": theme.bgSec,
        "--guide-raised": theme.bgTer,
        "--guide-hover": theme.bgHov,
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
            tabIndex={tab === "umrah" ? 0 : undefined}
          >
            {tab === "hajj" ? <HajjCarousel /> : <UmrahGuide />}
          </div>
        ))}
      </div>
    </div>
  );
}
