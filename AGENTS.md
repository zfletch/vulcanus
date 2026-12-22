# Working on Vulcanus

UI consistency is the first design priority. Before changing the reader, identify the nearest existing screen or control. Trace what happens before and after a click, tap, or keypress. Reuse its component, template and styles. Give mutually exclusive views one explicit current state and derive the visible content, labels, icons and accessibility state from it.

Define repeated labels, group order and layout once. Compare every place they appear, including offline controls and accessible names.

Test transitions in both directions against the existing control. Check defaults, visibility, focus, selected or pressed states, alignment, margins and scrolling. Exercise empty, loading and error states where they apply. Use the reader on desktop and mobile, with keyboard and touch, in light and dark themes. Discuss intentional departures with the maintainer before shipping.

Use source data, documented normalization rules and the audited citation map for lookup. Discuss any proposed inference with the maintainer before implementing it. Report ambiguous data, verification gaps and material problems as soon as they surface. Use GitHub attachments or the Library for PR-only screenshots and keep them out of Git history.
