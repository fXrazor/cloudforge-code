/*---------------------------------------------------------------------------------------------
 *  CloudForge: which CLI engine (OpenTofu or Terraform) an architecture plans and deploys with.
 *--------------------------------------------------------------------------------------------*/

export type EngineName = 'openTofu' | 'terraform';
/** `auto` lets the service choose from `.terraform.lock.hcl` (OpenTofu unless the lock is Terraform-only). */
export type EngineChoice = 'auto' | EngineName;

export const ENGINE_CHOICES: readonly EngineChoice[] = ['auto', 'openTofu', 'terraform'];

export function engineChoiceKey(architectureId: string): string {
	return `cloudforge.engineChoice.${architectureId}`;
}

export function parseEngineChoice(value: unknown): EngineChoice {
	return value === 'openTofu' || value === 'terraform' ? value : 'auto';
}

export function engineName(engine: EngineName): string {
	return engine === 'openTofu' ? 'OpenTofu' : 'Terraform';
}

/** A fixed choice wins over whatever engine a caller asked for; `auto` keeps the caller's (or the service's) pick. */
export function effectiveEngine(choice: EngineChoice, requested?: EngineName): EngineName | undefined {
	return choice === 'auto' ? requested : choice;
}

/** Why a choice can't run here, or undefined when it can. */
export function engineChoiceProblem(choice: EngineChoice, installed: readonly EngineName[]): string | undefined {
	if (choice === 'auto' || installed.includes(choice)) {
		return undefined;
	}
	return `${engineName(choice)} is not installed. Install it on your PATH, or choose another engine.`;
}
