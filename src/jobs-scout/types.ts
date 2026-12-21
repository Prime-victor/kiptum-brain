export interface Job {
  id: string;          // source-unique, e.g. "remotive:12345"
  source: string;      // human name for attribution, e.g. "Remotive"
  title: string;
  company: string;
  url: string;         // original listing / apply link (always link back to the source)
  location: string;
  salaryText: string;  // as listed, may be empty
  salaryMinUsdYear?: number;
  posted: string;      // ISO date
  tags: string[];
  description: string; // plain text, truncated
}
