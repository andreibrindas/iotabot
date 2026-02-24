import type { ChatCompletionTool } from "openai/resources/chat/completions";

export type DomainName = "reminders" | "calendar" | "notes";

export interface DomainConfig {
  name: DomainName;
  label: string;
  description: string;
  schemas: ChatCompletionTool[];
}

export interface DomainSummary {
  name: DomainName;
  label: string;
  description: string;
}

const domainRegistry = new Map<DomainName, DomainConfig>();

export function registerDomain(config: DomainConfig): void {
  domainRegistry.set(config.name, config);
}

export function getDomainSchemas(domain: DomainName): ChatCompletionTool[] {
  const config = domainRegistry.get(domain);
  if (!config) {
    throw new Error(`Unknown domain: ${domain}`);
  }
  return config.schemas;
}

export function getDomainSummaries(): DomainSummary[] {
  return Array.from(domainRegistry.values()).map(({ name, label, description }) => ({
    name,
    label,
    description,
  }));
}
