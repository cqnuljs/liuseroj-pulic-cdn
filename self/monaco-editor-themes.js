// Monaco Editor 自定义主题定义
// 只包含自定义的 Tomorrow 和 Tomorrow Night Eighties 主题

function defineCustomThemes() {
    if (!window.monaco || !window.monaco.editor) {
        console.error('Monaco Editor not loaded yet');
        return;
    }

    console.log('Defining custom themes: tomorrow, tomorrow-night-eighties');
    
    try {
        // Tomorrow 主题（浅色）
        monaco.editor.defineTheme('tomorrow', {
            base: 'vs',
            inherit: true,
            rules: [
                { foreground: '8e908c', token: 'comment' },
                { foreground: '666969', token: 'keyword.operator.class' },
                { foreground: '666969', token: 'constant.other' },
                { foreground: '666969', token: 'source.php.embedded.line' },
                { foreground: 'c82829', token: 'variable' },
                { foreground: 'c82829', token: 'support.other.variable' },
                { foreground: 'c82829', token: 'string.other.link' },
                { foreground: 'c82829', token: 'string.regexp' },
                { foreground: 'c82829', token: 'entity.name.tag' },
                { foreground: 'c82829', token: 'entity.other.attribute-name' },
                { foreground: 'c82829', token: 'meta.tag' },
                { foreground: 'c82829', token: 'declaration.tag' },
                { foreground: 'f5871f', token: 'constant.numeric' },
                { foreground: 'f5871f', token: 'constant.language' },
                { foreground: 'f5871f', token: 'support.constant' },
                { foreground: 'f5871f', token: 'constant.character' },
                { foreground: 'f5871f', token: 'variable.parameter' },
                { foreground: 'f5871f', token: 'punctuation.section.embedded' },
                { foreground: 'f5871f', token: 'keyword.other.unit' },
                { foreground: 'c99e00', token: 'entity.name.class' },
                { foreground: 'c99e00', token: 'entity.name.type.class' },
                { foreground: 'c99e00', token: 'support.type' },
                { foreground: 'c99e00', token: 'support.class' },
                { foreground: '718c00', token: 'string' },
                { foreground: '718c00', token: 'constant.other.symbol' },
                { foreground: '718c00', token: 'entity.other.inherited-class' },
                { foreground: '718c00', token: 'markup.heading' },
                { foreground: '3e999f', token: 'keyword.operator' },
                { foreground: '3e999f', token: 'constant.other.color' },
                { foreground: '4271ae', token: 'entity.name.function' },
                { foreground: '4271ae', token: 'meta.function-call' },
                { foreground: '4271ae', token: 'support.function' },
                { foreground: '4271ae', token: 'keyword.other.special-method' },
                { foreground: '4271ae', token: 'meta.block-level' },
                { foreground: '8959a8', token: 'keyword' },
                { foreground: '8959a8', token: 'storage' },
                { foreground: '8959a8', token: 'storage.type' },
                { foreground: '373b41', background: 'e0e0e0', token: 'meta.separator' }
            ],
            colors: {
                'editor.foreground': '#4D4D4C',
                'editor.background': '#FFFFFF',
                'editor.selectionBackground': '#D6D6D6',
                'editor.lineHighlightBackground': '#EFEFEF',
                'editorCursor.foreground': '#AEAFAD',
                'editorWhitespace.foreground': '#D1D1D1'
            }
        });

        // Tomorrow Night Eighties 主题（深色）
        monaco.editor.defineTheme('tomorrow-night-eighties', {
            base: 'vs-dark',
            inherit: true,
            rules: [
                { background: '2D2D2D', token: '' },
                { foreground: '999999', token: 'comment' },
                { foreground: 'cccccc', token: 'keyword.operator.class' },
                { foreground: 'cccccc', token: 'constant.other' },
                { foreground: 'cccccc', token: 'source.php.embedded.line' },
                { foreground: 'f2777a', token: 'variable' },
                { foreground: 'f2777a', token: 'support.other.variable' },
                { foreground: 'f2777a', token: 'string.other.link' },
                { foreground: 'f2777a', token: 'entity.name.tag' },
                { foreground: 'f2777a', token: 'entity.other.attribute-name' },
                { foreground: 'f2777a', token: 'meta.tag' },
                { foreground: 'f2777a', token: 'declaration.tag' },
                { foreground: 'f2777a', token: 'markup.deleted.git_gutter' },
                { foreground: 'f99157', token: 'constant.numeric' },
                { foreground: 'f99157', token: 'constant.language' },
                { foreground: 'f99157', token: 'support.constant' },
                { foreground: 'f99157', token: 'constant.character' },
                { foreground: 'f99157', token: 'variable.parameter' },
                { foreground: 'f99157', token: 'punctuation.section.embedded' },
                { foreground: 'f99157', token: 'keyword.other.unit' },
                { foreground: 'ffcc66', token: 'entity.name.class' },
                { foreground: 'ffcc66', token: 'entity.name.type.class' },
                { foreground: 'ffcc66', token: 'support.type' },
                { foreground: 'ffcc66', token: 'support.class' },
                { foreground: '99cc99', token: 'string' },
                { foreground: '99cc99', token: 'constant.other.symbol' },
                { foreground: '99cc99', token: 'entity.other.inherited-class' },
                { foreground: '99cc99', token: 'markup.heading' },
                { foreground: '99cc99', token: 'markup.inserted.git_gutter' },
                { foreground: '66cccc', token: 'keyword.operator' },
                { foreground: '66cccc', token: 'constant.other.color' },
                { foreground: '6699cc', token: 'entity.name.function' },
                { foreground: '6699cc', token: 'meta.function-call' },
                { foreground: '6699cc', token: 'support.function' },
                { foreground: '6699cc', token: 'keyword.other.special-method' },
                { foreground: '6699cc', token: 'meta.block-level' },
                { foreground: '6699cc', token: 'markup.changed.git_gutter' },
                { foreground: 'cc99cc', token: 'keyword' },
                { foreground: 'cc99cc', token: 'storage' },
                { foreground: 'cc99cc', token: 'storage.type' },
                { foreground: 'cc99cc', token: 'entity.name.tag.css' },
                { foreground: 'cdcdcd', background: 'f2777a', token: 'invalid' },
                { foreground: 'cdcdcd', background: '99cccc', token: 'meta.separator' },
                { foreground: 'cdcdcd', background: 'cc99cc', token: 'invalid.deprecated' }
            ],
            colors: {
                'editor.foreground': '#CCCCCC',
                'editor.background': '#2D2D2D',
                'editor.selectionBackground': '#515151',
                'editor.lineHighlightBackground': '#393939',
                'editorCursor.foreground': '#CCCCCC',
                'editorWhitespace.foreground': '#515151'
            }
        });

        console.log('Custom themes defined successfully');
    } catch (error) {
        console.error('Error defining custom themes:', error);
    }
}

// 如果Monaco已经加载，立即定义主题
if (window.monaco && window.monaco.editor) {
    console.log('Monaco already loaded, defining themes immediately');
    defineCustomThemes();
}
