module.exports = function (eleventyConfig) {
  // Copy static assets directly to output
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/llms.txt");

  // Puts a block (a lesson's Drills box) right after the lesson's n-th Exercise box, counting
  // from 1, and leaves the lesson alone when it has no such exercise. The lessons are written by
  // hand, the drills come from course data: this is where the two meet, without the lesson's
  // own markup having to change.
  eleventyConfig.addFilter("afterExercise", (content, ordinal, block) => {
    let seen = 0;
    return content.replace(
      /<details class="exercise">[\s\S]*?<\/details>\n?/g,
      (exercise) => (++seen === ordinal ? exercise + block : exercise),
    );
  });

  // Watch for CSS changes
  eleventyConfig.addWatchTarget("./src/css/");

  let markdownIt = require("markdown-it");
  let markdownItOptions = {
    html: true,
    breaks: true,
    linkify: true,
  };

  eleventyConfig.setLibrary("md", markdownIt(markdownItOptions));

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      layouts: "_layouts",
    },
    templateFormats: ["html", "md", "njk"],
    htmlTemplateEngine: "njk",
    markdownTemplateEngine: "njk",
  };
};
