// =========================================
// Agent Skills entry at the top of the home feed: one card that links to /skills.
// Agent Skills is its own page (app/skills.html), not part of Tutorials. Styles: css/feed/skills-entry.css.
// =========================================

// Same icon as the grid menu's Agent Skills item, with the AlterWords four-point star.
const ICON = `
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3.5" y="4" width="17" height="16" rx="3"></rect>
    <path d="M8 10l-2 2 2 2M16 10l2 2-2 2"></path>
    <path d="M12.00 9.20 Q12.60 11.40 14.80 12.00 Q12.60 12.60 12.00 14.80 Q11.40 12.60 9.20 12.00 Q11.40 11.40 12.00 9.20Z" fill="currentColor" stroke="none"></path>
  </svg>`;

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
