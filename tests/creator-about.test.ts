import { describe, expect, it } from 'vitest';
import { aboutBlocksSchema, aboutDraftSchema, newAboutBlock } from '../shared/creator-blocks.js';
import { editableAboutBlocks, youtubeVideoId } from '../shared/creator-about-content.js';
import { validateCreatorWebsiteContent } from '../shared/creator-content-validation.js';
import { emptyCreatorWebsiteContent } from '../shared/creator-website.js';

describe('About Me blocks', () => {
  it('assigns stable identifiers to legacy blocks without changing their text or order', () => {
    const legacy = [{ type: 'text' as const, text: 'First\n\nSecond' }, { type: 'text' as const, text: 'Another' }];
    const blocks = editableAboutBlocks(legacy);
    expect(blocks).toEqual(editableAboutBlocks(legacy));
    expect(blocks.map(block => block.type)).toEqual(['story', 'story']);
    expect(blocks[0]).toMatchObject({ text: legacy[0]!.text, version: 1, hidden: false });
    expect(new Set(blocks.map(block => block.id)).size).toBe(2);
  });

  it('rejects duplicate identifiers and validates hidden blocks too', () => {
    const block = { ...newAboutBlock('story'), text: 'Story' };
    expect(aboutBlocksSchema.safeParse([block]).success).toBe(true);
    expect(aboutBlocksSchema.safeParse([block, { ...block, hidden: true }]).success).toBe(false);
    expect(aboutBlocksSchema.safeParse([{ ...block, hidden: true, text: 'a'.repeat(5001) }]).success).toBe(false);
  });

  it.each(['javascript:alert(1)', 'https://name:secret@example.com', 'http://example.com'])(
    'rejects unsafe external destination %s', url => {
      expect(aboutBlocksSchema.safeParse([{ ...newAboutBlock('links'), links: [{ label: 'Site', url }] }]).success).toBe(false);
    },
  );

  it('keeps incomplete draft fields and rejects oversized website snapshots', () => {
    const draft = { version: 1, revision: null, baseline: 'a'.repeat(64), blocks: [newAboutBlock('links')], removed: [] };
    expect(aboutDraftSchema.safeParse(draft).success).toBe(true);
    const about = Array.from({ length: 20 }, () => ({ ...newAboutBlock('story'), text: '漢'.repeat(5000) }));
    expect(aboutBlocksSchema.safeParse(about).success).toBe(true);
    expect(validateCreatorWebsiteContent({ ...emptyCreatorWebsiteContent(), about }).success).toBe(false);
    expect(aboutBlocksSchema.safeParse([...about, newAboutBlock('gallery')]).success).toBe(false);
  });

  it('accepts provider video IDs and rejects lookalike hostnames', () => {
    expect(youtubeVideoId('https://youtu.be/abcdefghijk?t=10')).toBe('abcdefghijk');
    expect(youtubeVideoId('https://www.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(youtubeVideoId('https://www.youtube.com.evil.example/watch?v=abcdefghijk')).toBeNull();
  });
});
