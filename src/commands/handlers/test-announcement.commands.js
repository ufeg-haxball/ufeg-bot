const { ANNOUNCEMENT_PREVIEWS } = require('../announcement-previews');
const { announce } = require('../helpers');

module.exports = function createTestAnnouncementCommands() {
  return [{
    name: 'test', aliases: [], category: 'admin', adminOnly: true,
    usage: '!test rating', usageEn: '!test rating',
    description: 'Anons örneklerini yalnızca komutu kullanan yöneticiye gösterir.',
    execute(context) {
      const key = String(context.args[0] ?? '').toLowerCase();
      const preview = Object.hasOwn(ANNOUNCEMENT_PREVIEWS, key) && ANNOUNCEMENT_PREVIEWS[key];
      if (context.args.length !== 1 || !preview) {
        const names = Object.keys(ANNOUNCEMENT_PREVIEWS).join(', ');
        announce(context.room, context.session.language === 'en'
          ? `ℹ️ Usage: !test <announcement> · Available: ${names}`
          : `ℹ️ Kullanım: !test <anons> · Kullanılabilir: ${names}`,
        context.player.id, { color: 0xd7d7d7, style: 'normal' });
        return;
      }
      preview(context);
    },
  }];
};
