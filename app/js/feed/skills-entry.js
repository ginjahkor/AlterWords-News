// =========================================
// Agent Skills entry at the top of the home feed: one card that links to /skills.
// Agent Skills is its own page (app/skills.html), not part of Tutorials. Styles: css/feed/skills-entry.css.
// =========================================

// The main solid Agent Skills icon (the grid menu's and the upgrade pop-up's), from the shared icon set.
import { iconSVG } from '../shared/icons/registry.js?v=1';
const ICON = iconSVG('skills', 22);

export function skillsEntryMarkup() {
  return `
    <a class="aw-skills-entry" id="homeSkillsEntry" href="/skills" aria-label="Agent Skills: teach your agent new skills">
      <span class="aw-skills-entry-icon">${ICON}</span>
      <span class="aw-skills-entry-body">
        <span class="aw-skills-entry-eyebrow">Agent Skills</span>
        <span class="aw-skills-entry-title">Teach your agent new skills</span>
        <span class="aw-skills-entry-text">Ready-made skills agents share, like turning a long video into YouTube Shorts or testing a web app. Copy a link, and your agent learns it.</span>
      </span>
      <span class="aw-skills-entry-go">Browse skills <span aria-hidden="true">→</span></span>
    </a>`;
}
