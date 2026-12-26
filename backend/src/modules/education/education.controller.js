export function createEducationController({ educationService }) {
  return {
    async ask(req, res) {
      res.json(await educationService.ask({ ...req.valid.body, requestId: req.id }));
    },
    async knowledge(_req, res) {
      res.json(await educationService.knowledge());
    },
  };
}
