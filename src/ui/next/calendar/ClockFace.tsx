import { memo } from "react";
import { calendarLocale } from "../../../calendar/format.js";

const Dial = memo(function Dial({ lang }: { lang: string }) {
  const digits = new Intl.NumberFormat(calendarLocale(lang));
  return (
    <>
      <circle r="98" fill="#fff" stroke="#193e78" strokeWidth="4" />
      {Array.from({ length: 60 }, (_, i) => (
        <path key={i} transform={`rotate(${i * 6})`} d={i % 5 ? "M0 -91v3" : "M0 -91v7"}
          stroke={i % 5 ? "#bbcadc" : "#193e78"} strokeWidth={i % 5 ? 1 : 2} />
      ))}
      {Array.from({ length: 12 }, (_, i) => {
        const angle = i * Math.PI / 6;
        return (
          <text key={i} x={70 * Math.sin(angle)} y={-70 * Math.cos(angle)} dy=".35em"
            textAnchor="middle" fill="#153465">
            {digits.format(i || 12)}
          </text>
        );
      })}
    </>
  );
});

export function ClockFace({ now, lang }: { now: Date; lang: string }) {
  const minute = now.getMinutes();
  const hour = now.getHours() % 12 + minute / 60;
  return (
    <svg className="lingop-calendar-face" viewBox="-100 -100 200 200" aria-hidden="true" strokeLinecap="round">
      <Dial lang={lang} />
      <path d="M0 6V-47" transform={`rotate(${hour * 30})`} stroke="#153465" strokeWidth="8" />
      <path d="M0 9V-78" transform={`rotate(${minute * 6})`} stroke="#176bdf" strokeWidth="5" />
      <circle r="5" fill="#ff782e" stroke="white" strokeWidth="1.5" />
    </svg>
  );
}

export const Landscape = memo(function Landscape({ night }: { night: boolean }) {
  return (
    <div className="lingop-calendar-landscape" aria-hidden="true">
      <svg viewBox="0 0 1200 200" preserveAspectRatio="none">
        <path fill="var(--ridge)" d="M0 30 84 84 186 19 330 120 390 95 555 162 738 109 793 122 965 32 1030 70 1135 1 1200 54V200H0Z" />
        <path fill="var(--peaks)" d="m137 50 49-31 56 39-39-13-13 8-14-12ZM913 59l52-27 45 26-34-9-14 8-11-7ZM1074 41l61-40 59 48-48-23-16 10-15-7Z" />
        <path fill="var(--hills)" d="M0 49Q210 99 405 151T845 152Q1010 89 1200 67V200H0Z" />
        <path fill="var(--forest)" d="M0 107Q200 106 460 181T970 156Q1100 107 1200 109V200H0Z" />
      </svg>
      <svg viewBox="0 0 360 190" className="lingop-calendar-camp">
        {([[8, 156], [77, 122], [121, 79], [298, 72], [330, 107]] as const).map(([x, h]) => (
          <path key={x} transform={`translate(${x} 160) scale(${h / 100})`}
            fill="var(--forest)" d="M-4 0v-14h-20l13-24h-9l13-25h-7l14-37 14 37H7l13 25h-9l13 24H4V0Z" />
        ))}
        <path d="M142 161l43-76 47 76Z" fill="#ffd47b" />
        <path d="M185 85h57l48 76h-58Z" fill="#ff924c" />
        <path d="M165 161l21-57 21 57Z" fill={night ? "#fff6b5" : "#984533"} />
        <path d="M129 161l56-76 62 76M242 85l60 76" fill="none" stroke="#ffdb98" strokeWidth="2" />
        <path d="M185 84V49" stroke="var(--forest)" strokeWidth="3" />
        <path d="M186 49l33 9-33 10Z" fill="#ff6145" />
      </svg>
    </div>
  );
});
