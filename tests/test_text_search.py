from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from search_data import visible


class ArticleTextTests(unittest.TestCase):
    def test_only_visible_article_text_enters_the_search_projection(self):
        article = {"head":"Word", "html":'<p title="metadata">pre<i>c</i>or &amp; <b>pray</b></p>'
                   '<div hidden><span>hidden</span> ignored</div><script>script</script>'
                   '<span aria-hidden="true">ornament</span><span style="display:none">secret</span>'
                   '<template>never</template><details><summary>Examples</summary>Visible when opened</details>'}
        words = " ".join(visible("ubs",article).split())
        self.assertEqual(words, "Word precor & pray Examples")
