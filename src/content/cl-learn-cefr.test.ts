import { expect, it } from "vitest";
import {
  cefrTopicEntries,
  fetchCEFRConceptsByTopic,
  normalizeCEFRTopic,
  topics_valid_concepts,
} from "./cl-learn-cefr.js";

it("lists Emergencies once and accepts the spelling in saved Classic selections", () => {
  const saved = "2; 2T: Emergengies";
  const topic = "2; 2T: Emergencies";
  expect(cefrTopicEntries.some(entry => entry.topic === saved)).toBe(false);
  expect(topics_valid_concepts.filter(entry => entry.topic === topic)).toHaveLength(1);
  expect(normalizeCEFRTopic(saved)).toBe(topic);
  expect(normalizeCEFRTopic(topic)).toBe(topic);
  expect(normalizeCEFRTopic("Retired")).toBe("Retired");

  const lessons = fetchCEFRConceptsByTopic(topic);
  expect(lessons.length).toBeGreaterThan(0);
  expect(lessons.every(entry => entry.topic === topic)).toBe(true);
  expect(fetchCEFRConceptsByTopic(saved)).toEqual(lessons);
});
