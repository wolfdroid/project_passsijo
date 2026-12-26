export function createEducationController({ educationService }) {
  return {
    async ask(req, res) {
      res.json(await educationService.ask({ ...req.valid.body, userId: req.auth.userId, requestId: req.id }));
    },
    async knowledge(_req, res) {
      res.json(await educationService.knowledge());
    },
    async capabilities(_req, res) {
      res.json({ data: [await educationService.getState()] });
    },
    async switchCapability(req, res) {
      res.json(await educationService.switchCapability({ ...req.valid.body, actorUserId: req.auth.userId, requestId: req.id }));
    },
    async approveModel(req, res) {
      res.json(await educationService.approveModel({ ...req.valid.body, actorUserId: req.auth.userId, requestId: req.id }));
    },
  };
}
