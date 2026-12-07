/**
 * A region is stored either as its display label ("UK South") or as the provider's code
 * ("uksouth", as written in Terraform). Both name the same region; this maps a stored value
 * onto the listed option so the form, the checks and the code agree.
 */
const regionKey = (name: string) => name.toLowerCase().replace(/\s/g, '');

export function listedRegion(value: string, options: readonly string[]): string {
	if (!value || options.includes(value)) { return value; }
	return options.find(option => regionKey(option) === regionKey(value)) ?? value;
}
