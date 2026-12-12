# Prints the first code block under "## Verification", without empty lines.
/^## / { on = ($0 ~ /^## Verification[ \t]*$/) }
on && /^```/ { if (code) exit; code = 1; next }
on && code && NF
