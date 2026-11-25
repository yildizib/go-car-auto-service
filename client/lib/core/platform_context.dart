/// A platform identity is separate from every tenant membership.
class PlatformContext {
  const PlatformContext({required this.identity});
  final String identity;
}
