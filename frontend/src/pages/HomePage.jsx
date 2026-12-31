import { Link } from "react-router-dom";
import { SAMPLE_SLUG } from "../lib/sample.js";
import { useMemo } from "react";
import Clouds from "../components/Clouds.jsx";
import DocsSection from "../components/DocsSection.jsx";
import Footer from "../components/Footer.jsx";
import Header from "../components/Header.jsx";
import HeroActions from "../components/HeroActions.jsx";
import SkyFlight from "../components/SkyFlight.jsx";

function randomGenerator(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export default function HomePage() {
  const stars = useMemo(() => {
    const random = randomGenerator(42);
    return Array.from({ length: 110 }, () => ({
      left: `${random() * 100}%`,
      top: `${random() * 62}%`,
      size: 1 + random() * 1.2,
      opacity: 0.12 + random() * 0.38,
    }));
  }, []);

  return (
    <div className="flex min-h-dvh flex-col font-sans">
      <Header />
      <div className="flex-1 overflow-x-clip">
        <main id="main" tabIndex={-1}
          data-sky="true"
          className="relative -mt-16 flex min-h-dvh flex-col items-center overflow-hidden pt-16"
        >
          <span hidden="" />

          {stars.map((star, index) => (
            <span
              key={index}
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full bg-core"
              style={{
                left: star.left,
                top: star.top,
                width: `${star.size}px`,
                height: `${star.size}px`,
                opacity: star.opacity,
              }}
            />
          ))}

          <Clouds />

          <h1 className="relative mt-[18vh] max-w-6xl px-6 text-center text-[min(46px,12vw)] font-medium leading-[1.04] md:mt-[15vh] md:text-[88px]">
            You built it.
            <br />
            Now{" "}
            <span className="glow-text" data-glow="tell">
              tell
            </span>{" "}
            the story
          </h1>
          <p className="hero-lead relative mt-6 max-w-2xl px-6 text-center text-base leading-7 md:text-lg">
            Answer a few questions about what you made, say it in your own voice, and get a short video where you are the hero.
            What it says about your code is checked against your code.
          </p>
          {SAMPLE_SLUG ? (
            <p className="relative mt-4 text-center">
              <Link to={`/t/${SAMPLE_SLUG}`}>Watch a sample story, no account needed</Link>
            </p>
          ) : null}
          <HeroActions />
          <SkyFlight />
        </main>
        <DocsSection />
        <Footer />
      </div>
    </div>
  );
}