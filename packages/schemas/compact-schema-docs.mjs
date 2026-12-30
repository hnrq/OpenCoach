import { readFileSync, writeFileSync } from "node:fs";

const files = [
	"../../.pi/context/coaching/schemas/diet-schema.md",
	"../../.pi/context/coaching/schemas/training-schema.md",
	"../../.pi/context/coaching/schemas/appointment-schema.md",
];

// Strip zod2md's table-padding spaces and verbose HTML tags so agents spend tokens on fields, not layout.
const compact = (md) =>
	md
		.split("\n")
		.filter((line) => !/\|\s*`?(?:daily_targets|circuits|working_sets|progression_rule|progression_logic|targets)`?\s*\|/.test(line))
		.map((line) => {
			if (/^\|[\s:|-]+\|$/.test(line)) {
				return line.replace(/(:?)-+(:?)/g, "$1---$2").replace(/ +/g, "");
			}
			return line
				.replace(/<\/?ul>/g, "")
				.replace(/<\/?i>/g, "")
				.replace(/<\/?b>/g, "")
				.replace(/<\/?code>/g, "`")
				.replace(/<li>/g, "; ")
				.replace(/<\/li>/g, "")
				.replace(/`: ; /g, "`: ")
				.replace(/\| ; /g, "| ")
				.replace(/ {2,}/g, " ")
				.replace(/(?<!\\) ?\| ?/g, " | ")
				.replace(/^ \| /, "| ")
				.replace(/ \| $/, " |")
				.trimEnd();
		})
		.join("\n")
		.replace(/\n{3,}/g, "\n\n");

for (const file of files) {
	const raw = readFileSync(file, "utf8");
	const out = compact(raw);
	writeFileSync(file, out);
	console.log(`${file}: ${raw.length}B -> ${out.length}B`);
}
