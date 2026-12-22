const { defineConfig } = require("eslint/config")
const expo = require("eslint-config-expo/flat")

module.exports = defineConfig([
	expo,
	{ ignores: ["android/**", "ios/**", "dist/**", ".expo/**", "superadmin-web/**"] },
	{
		files: ["**/*.ts", "**/*.tsx"],
		rules: {
			"@typescript-eslint/no-explicit-any": "error",
			"no-console": "error",
			"import/no-named-as-default-member": "off",
		},
	},
])
