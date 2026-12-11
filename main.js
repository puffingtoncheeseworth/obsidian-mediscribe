/* 
  SAVE THIS FILE AS: main.js 
  PLACE IN: .obsidian/plugins/obsidian-mediscribe/
*/

const { Plugin, EditorSuggest, Setting, PluginSettingTab, Notice } = require('obsidian');

const DEFAULT_SETTINGS = {
    phrases: [
        { id: '1', trigger: 'soap', expansion: 'S: ***\nO: ***\nA: ***\nP: ***', category: 'General' }
    ],
    includeNotes: true,
    notesFolder: ''
};

module.exports = class MediScribePlugin extends Plugin {
    async onload() {
        await this.loadSettings();

        this.addCommand({
            id: 'jump-next-wildcard',
            name: 'Jump to Next Wildcard (***)',
            hotkeys: [{ modifiers: [], key: 'F2' }],
            editorCallback: (editor) => this.jumpToNextWildcard(editor)
        });

        this.registerEditorSuggest(new DotPhraseSuggest(this.app, this));
        this.addSettingTab(new MediScribeSettingTab(this.app, this));
    }

    jumpToNextWildcard(editor) {
        const content = editor.getValue();
        const cursor = editor.getCursor();
        const offset = editor.posToOffset(cursor);
        
        let nextIndex = content.indexOf('***', offset);
        if (nextIndex === -1) nextIndex = content.indexOf('***');

        if (nextIndex !== -1) {
            const start = editor.offsetToPos(nextIndex);
            const end = editor.offsetToPos(nextIndex + 3);
            editor.setSelection(start, end);
            editor.scrollIntoView({ from: start, to: end });
        }
    }

    async loadSettings() {
        this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }
};

class DotPhraseSuggest extends EditorSuggest {
    constructor(app, plugin) {
        super(app);
        this.plugin = plugin;
    }

    onTrigger(cursor, editor, file) {
        const line = editor.getLine(cursor.line);
        const sub = line.substring(0, cursor.ch);
        // Updated: requires at least one character after the dot
        const match = sub.match(/\.([a-zA-Z0-9_-]+)$/);

        if (match) {
            return {
                start: { line: cursor.line, ch: match.index },
                end: cursor,
                query: match[1]
            };
        }
        return null;
    }

    getSuggestions(context) {
        const query = context.query.toLowerCase();
        const suggestions = [];

        // 1. Custom Phrases
        this.plugin.settings.phrases.forEach(p => {
            if (p.trigger.toLowerCase().startsWith(query)) {
                suggestions.push({ type: 'phrase', value: p });
            }
        });

        // 2. Obsidian Notes & Images
        if (this.plugin.settings.includeNotes) {
            const files = this.app.vault.getFiles();
            const targetFolder = this.plugin.settings.notesFolder.trim();
            const imgExts = ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'bmp'];

            files.forEach(file => {
                if (targetFolder.length > 0 && !file.path.startsWith(targetFolder)) return;

                const name = file.extension === 'md' ? file.basename : file.name;
                if (name.toLowerCase().startsWith(query)) {
                    if (file.extension === 'md') {
                        suggestions.push({ type: 'note', value: file });
                    } else if (imgExts.includes(file.extension.toLowerCase())) {
                        suggestions.push({ type: 'image', value: file });
                    }
                }
            });
        }
        
        return suggestions;
    }

    renderSuggestion(suggestion, el) {
        const text = suggestion.type === 'phrase' 
            ? "." + suggestion.value.trigger 
            : "." + (suggestion.type === 'note' ? suggestion.value.basename : suggestion.value.name);
            
        el.createEl("div", { text: text, cls: "suggestion-content" });
    }

    selectSuggestion(suggestion, evt) {
        if (!this.context) return;
        const editor = this.context.editor;
        
        if (suggestion.type === 'phrase') {
             editor.replaceRange(suggestion.value.expansion, this.context.start, this.context.end);
        } else if (suggestion.type === 'note') {
             this.app.vault.read(suggestion.value).then(content => {
                 editor.replaceRange(content, this.context.start, this.context.end);
             });
        } else if (suggestion.type === 'image') {
             editor.replaceRange('![[' + suggestion.value.path + ']]', this.context.start, this.context.end);
        }
    }
}

class MediScribeSettingTab extends PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display() {
        const { containerEl } = this;
        containerEl.empty();
        containerEl.createEl('h2', { text: 'MediScribe Settings' });

        new Setting(containerEl)
            .setName('Include Obsidian Notes & Images')
            .setDesc('When typing a dot phrase, search for notes and images in your vault.')
            .addToggle(toggle => toggle
                .setValue(this.plugin.settings.includeNotes)
                .onChange(async (value) => {
                    this.plugin.settings.includeNotes = value;
                    await this.plugin.saveSettings();
                    this.display();
                }));
        
        if (this.plugin.settings.includeNotes) {
            new Setting(containerEl)
                .setName('Limit to Folder')
                .setDesc('Only suggest files from this folder path (e.g., "Templates/Medical").')
                .addText(text => text
                    .setPlaceholder('Templates')
                    .setValue(this.plugin.settings.notesFolder)
                    .onChange(async (value) => {
                        this.plugin.settings.notesFolder = value;
                        await this.plugin.saveSettings();
                    }));
        }
        
        containerEl.createEl('hr');
        containerEl.createEl('h3', { text: 'Add New Phrase' });
        
        let newTrigger = '';
        let newExpansion = '';

        new Setting(containerEl)
            .setName('Trigger')
            .addText(text => text.setPlaceholder('soap').onChange(v => newTrigger = v));

        new Setting(containerEl)
            .setName('Expansion')
            .addTextArea(text => text.setPlaceholder('Expansion content...').onChange(v => newExpansion = v));

        new Setting(containerEl)
            .addButton(btn => btn
                .setButtonText('Add Phrase')
                .setCta()
                .onClick(async () => {
                    if (!newTrigger || !newExpansion) return;
                    const cleanTrigger = newTrigger.startsWith('.') ? newTrigger.slice(1) : newTrigger;
                    this.plugin.settings.phrases.push({
                        id: Date.now().toString(),
                        trigger: cleanTrigger,
                        expansion: newExpansion,
                        category: 'Custom'
                    });
                    await this.plugin.saveSettings();
                    this.display();
                }));

        containerEl.createEl('hr');
        containerEl.createEl('h3', { text: 'Your Phrases' });

        this.plugin.settings.phrases.forEach((phrase, index) => {
            new Setting(containerEl)
                .setName('.' + phrase.trigger)
                .addButton(btn => btn
                    .setIcon('trash')
                    .onClick(async () => {
                        this.plugin.settings.phrases.splice(index, 1);
                        await this.plugin.saveSettings();
                        this.display();
                    }));
        });
    }
}