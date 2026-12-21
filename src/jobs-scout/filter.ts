import type { Job } from './types.js';

const ROLE = /engineer|developer|front.?end|full.?stack|react|typescript|devops|platform|\bsre\b|\bai\b|\bml\b|llm|automation|back.?end|django|\.net|software|programmer/i;
const NOT_ROLE = /manager|sales|recruit|intern\b|internship|principal|staff\b|director|head of|\bvp\b|account|support|marketing|writer|tutor|trainer|annotat|data entry|evaluator|teacher|lead generation/i;

// Kenya-eligible remote locations. Lists of specific countries without Kenya/Africa are treated as ineligible.
const OK_LOCATION = /worldwide|anywhere|global|africa|kenya|nairobi|emea|international|any location|^remote$/i;

export function looksRelevant(j: Job): boolean {
  return ROLE.test(j.title) && !NOT_ROLE.test(j.title);
}

export function locationOk(j: Job): boolean {
  const loc = (j.location ?? '').trim();
  return !loc || OK_LOCATION.test(loc);
}
