export function createEducationController({ educationService }) {
  return {
    async ask(req, res) {
      res.json(await educationService.ask({ ...req.valid.body, requestId: req.id }));
    },
  };
}
