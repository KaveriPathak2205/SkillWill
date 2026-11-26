function Database() {
  throw new Error("SkillLoop uses node:sqlite. Pass a client into drizzle().");
}

module.exports = Database;
